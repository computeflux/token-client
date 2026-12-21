package proxy

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net"
	"os"
	"strconv"
	"strings"
	"time"

	localtunnel "token-wails/app/pkg/localtunnel"

	"github.com/libp2p/go-yamux/v5"
	"github.com/quic-go/quic-go"
)

const (
	p2pALPN            = "tee-p2p/1"
	p2pMagicRequest    = "TEEP2P01"
	p2pMagicReply      = "TEEP2P02"
	p2pPunchInterval   = 100 * time.Millisecond
	p2pStunPort        = "19001"
	p2pStunMagicCookie = uint32(0x2112A442)
	p2pStunAttrXorAddr = uint16(0x0020)
)

// directState 一条已建立的 P2P QUIC 直连（relay yamux 会话保留作控制/兜底）。
type directState struct {
	conn *quic.Conn
	tr   *quic.Transport
	udp  net.PacketConn
}

func (d *directState) close() {
	if d == nil {
		return
	}
	if d.conn != nil {
		_ = d.conn.CloseWithError(0, "closed")
	}
	if d.tr != nil {
		_ = d.tr.Close()
	}
	if d.udp != nil {
		_ = d.udp.Close()
	}
}

// quicStream 适配 *quic.Stream 为 localtunnel.Stream：Close 只关闭发送方向，
// 需要 CancelRead 释放接收方向与流控。
type quicStream struct {
	*quic.Stream
}

func (s *quicStream) Close() error {
	err := s.Stream.Close()
	s.Stream.CancelRead(0)
	return err
}

func p2pQUICConfig() *quic.Config {
	return &quic.Config{
		MaxIdleTimeout:       60 * time.Second,
		KeepAlivePeriod:      10 * time.Second,
		HandshakeIdleTimeout: 5 * time.Second,
	}
}

// ── STUN-lite client ─────────────────────────────────────

func buildStunBindingRequest() ([]byte, [12]byte) {
	var tx [12]byte
	_, _ = rand.Read(tx[:])
	b := make([]byte, 20)
	binary.BigEndian.PutUint16(b[0:2], 0x0001)
	binary.BigEndian.PutUint32(b[4:8], p2pStunMagicCookie)
	copy(b[8:20], tx[:])
	return b, tx
}

func parseStunMappedAddr(resp []byte, tx [12]byte) (localtunnel.Candidate, error) {
	if len(resp) < 20 {
		return localtunnel.Candidate{}, errors.New("stun response too short")
	}
	if binary.BigEndian.Uint16(resp[0:2]) != 0x0101 {
		return localtunnel.Candidate{}, errors.New("not a binding success response")
	}
	if binary.BigEndian.Uint32(resp[4:8]) != p2pStunMagicCookie {
		return localtunnel.Candidate{}, errors.New("bad stun magic cookie")
	}
	if !bytes.Equal(resp[8:20], tx[:]) {
		return localtunnel.Candidate{}, errors.New("stun transaction id mismatch")
	}
	msgLen := int(binary.BigEndian.Uint16(resp[2:4]))
	end := 20 + msgLen
	if msgLen%4 != 0 || end > len(resp) {
		return localtunnel.Candidate{}, errors.New("bad stun message length")
	}
	off := 20
	for off+4 <= end {
		typ := binary.BigEndian.Uint16(resp[off : off+2])
		l := int(binary.BigEndian.Uint16(resp[off+2 : off+4]))
		off += 4
		if off+l > end {
			return localtunnel.Candidate{}, errors.New("truncated stun attribute")
		}
		if typ == p2pStunAttrXorAddr {
			if l < 4 {
				return localtunnel.Candidate{}, errors.New("short xor-mapped-address")
			}
			fam := resp[off+1]
			port := int(binary.BigEndian.Uint16(resp[off+2:off+4]) ^ uint16(p2pStunMagicCookie>>16))
			switch fam {
			case 0x01:
				if l < 8 {
					return localtunnel.Candidate{}, errors.New("short ipv4 xor-mapped-address")
				}
				cookie := make([]byte, 4)
				binary.BigEndian.PutUint32(cookie, p2pStunMagicCookie)
				b := make([]byte, 4)
				for i := 0; i < 4; i++ {
					b[i] = resp[off+4+i] ^ cookie[i]
				}
				return localtunnel.Candidate{IP: net.IP(b).String(), Port: port}, nil
			case 0x02:
				if l < 20 {
					return localtunnel.Candidate{}, errors.New("short ipv6 xor-mapped-address")
				}
				mask := make([]byte, 16)
				binary.BigEndian.PutUint32(mask[0:4], p2pStunMagicCookie)
				copy(mask[4:], tx[:])
				b := make([]byte, 16)
				for i := 0; i < 16; i++ {
					b[i] = resp[off+4+i] ^ mask[i]
				}
				return localtunnel.Candidate{IP: net.IP(b).String(), Port: port}, nil
			default:
				return localtunnel.Candidate{}, fmt.Errorf("unknown stun address family %d", fam)
			}
		}
		off += (l + 3) &^ 3
	}
	return localtunnel.Candidate{}, errors.New("xor-mapped-address not found")
}

func queryStun(conn *net.UDPConn, stunAddr *net.UDPAddr, timeout time.Duration) (localtunnel.Candidate, error) {
	req, tx := buildStunBindingRequest()
	deadline := time.Now().Add(timeout)
	if err := conn.SetDeadline(deadline); err != nil {
		return localtunnel.Candidate{}, err
	}
	defer func() { _ = conn.SetDeadline(time.Time{}) }()
	if _, err := conn.WriteToUDP(req, stunAddr); err != nil {
		return localtunnel.Candidate{}, err
	}
	buf := make([]byte, 1500)
	for time.Now().Before(deadline) {
		n, _, err := conn.ReadFromUDP(buf)
		if err != nil {
			return localtunnel.Candidate{}, err
		}
		if cand, perr := parseStunMappedAddr(buf[:n], tx); perr == nil {
			return cand, nil
		}
	}
	return localtunnel.Candidate{}, errors.New("stun query timeout")
}

func gatherLocalCandidates(udpConn *net.UDPConn) []localtunnel.Candidate {
	localAddr, ok := udpConn.LocalAddr().(*net.UDPAddr)
	if !ok {
		return nil
	}
	port := localAddr.Port
	ifaces, err := net.Interfaces()
	if err != nil {
		return nil
	}
	seen := make(map[string]bool)
	var out []localtunnel.Candidate
	add := func(ip net.IP) {
		v4 := ip.To4()
		if v4 == nil || v4.IsUnspecified() || v4.IsMulticast() {
			return
		}
		s := v4.String()
		key := net.JoinHostPort(s, strconv.Itoa(port))
		if seen[key] {
			return
		}
		seen[key] = true
		out = append(out, localtunnel.Candidate{IP: s, Port: port})
	}
	for _, iface := range ifaces {
		if iface.Flags&net.FlagUp == 0 {
			continue
		}
		addrs, err := iface.Addrs()
		if err != nil {
			continue
		}
		for _, a := range addrs {
			switch v := a.(type) {
			case *net.IPNet:
				add(v.IP)
			case *net.IPAddr:
				add(v.IP)
			}
		}
	}
	return out
}

func collectCandidates(udpConn *net.UDPConn, stunAddr *net.UDPAddr, timeout time.Duration) ([]localtunnel.Candidate, error) {
	seen := make(map[string]bool)
	var out []localtunnel.Candidate
	add := func(c localtunnel.Candidate) {
		if net.ParseIP(c.IP) == nil || c.Port < 1 || c.Port > 65535 {
			return
		}
		key := net.JoinHostPort(c.IP, strconv.Itoa(c.Port))
		if seen[key] {
			return
		}
		seen[key] = true
		out = append(out, c)
	}
	var stunErr error
	if stunAddr != nil {
		cand, err := queryStun(udpConn, stunAddr, timeout)
		if err != nil {
			stunErr = err
		} else {
			add(cand)
		}
	}
	for _, c := range gatherLocalCandidates(udpConn) {
		add(c)
	}
	if len(out) == 0 {
		if stunErr != nil {
			return nil, fmt.Errorf("no p2p candidates (stun: %v)", stunErr)
		}
		return nil, errors.New("no p2p candidates")
	}
	return out, nil
}

func punchPacket(magic string, nonce []byte) []byte {
	b := make([]byte, len(magic)+len(nonce))
	copy(b, magic)
	copy(b[len(magic):], nonce)
	return b
}

func punchLoop(ctx context.Context, conn *net.UDPConn, candidates []localtunnel.Candidate, nonce []byte, timeout time.Duration) (*net.UDPAddr, error) {
	reqPkt := punchPacket(p2pMagicRequest, nonce)
	replyPkt := punchPacket(p2pMagicReply, nonce)

	targets := make([]*net.UDPAddr, 0, len(candidates))
	for _, c := range candidates {
		addr, err := net.ResolveUDPAddr("udp4", net.JoinHostPort(c.IP, strconv.Itoa(c.Port)))
		if err == nil {
			targets = append(targets, addr)
		}
	}
	if len(targets) == 0 {
		return nil, errors.New("no valid p2p candidates")
	}

	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	buf := make([]byte, 1500)
	for {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		for _, t := range targets {
			_, _ = conn.WriteToUDP(reqPkt, t)
		}
		_ = conn.SetReadDeadline(time.Now().Add(p2pPunchInterval))
		n, src, err := conn.ReadFromUDP(buf)
		if err != nil {
			var ne net.Error
			if errors.As(err, &ne) && ne.Timeout() {
				if ctx.Err() != nil {
					return nil, ctx.Err()
				}
				continue
			}
			if ctx.Err() != nil {
				return nil, ctx.Err()
			}
			return nil, err
		}
		data := buf[:n]
		if bytes.Equal(data, reqPkt) {
			for i := 0; i < 3; i++ {
				_, _ = conn.WriteToUDP(replyPkt, src)
			}
			return src, nil
		}
		if bytes.Equal(data, replyPkt) {
			return src, nil
		}
	}
}

// ── P2P negotiation / loop ───────────────────────────────

func (gc *GatewayClient) isCurrentSession(session *yamux.Session) bool {
	gc.mu.Lock()
	defer gc.mu.Unlock()
	return gc.session == session
}

func (gc *GatewayClient) setDirect(session *yamux.Session, d *directState) bool {
	gc.mu.Lock()
	if gc.session != session {
		gc.mu.Unlock()
		d.close()
		return false
	}
	old := gc.direct
	gc.direct = d
	gc.mu.Unlock()
	if old != nil && old != d {
		old.close()
	}
	return true
}

func (gc *GatewayClient) clearDirect(d *directState) {
	gc.mu.Lock()
	if gc.direct == d {
		gc.direct = nil
	}
	gc.mu.Unlock()
}

func sleepCtx(ctx context.Context, d time.Duration) bool {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-ctx.Done():
		return false
	case <-t.C:
		return true
	}
}

// resolveStunAddr 解析 STUN 地址：优先 TOKEN_CLIENT_P2P_STUN 环境变量，
// 未设置时取 gateway 主机 + 19001（与 proxy-server port_forwards 默认一致）。
func resolveStunAddr(gatewayAddr string) (string, error) {
	if override := strings.TrimSpace(os.Getenv("TOKEN_CLIENT_P2P_STUN")); override != "" {
		return override, nil
	}
	host, _, err := net.SplitHostPort(gatewayAddr)
	if err != nil {
		return "", fmt.Errorf("bad gateway addr %q: %w", gatewayAddr, err)
	}
	return net.JoinHostPort(host, p2pStunPort), nil
}

func p2pUnsupported(err error) bool {
	if err == nil {
		return false
	}
	msg := err.Error()
	return strings.Contains(msg, "p2p not enabled") || strings.Contains(msg, "unknown control frame")
}

// p2pLoop 在 relay 连接建立后尝试打洞直连；直连断开自动重试，失败全部回退 relay。
func (gc *GatewayClient) p2pLoop(ctx context.Context, relaySession *yamux.Session) {
	backoff := 2 * time.Second
	const maxBackoff = 30 * time.Second
	for {
		if ctx.Err() != nil || !gc.isCurrentSession(relaySession) {
			return
		}
		d, err := gc.negotiateP2P(ctx, relaySession)
		if err != nil {
			if ctx.Err() != nil {
				return
			}
			if p2pUnsupported(err) {
				log.Printf("[P2P] server does not support P2P, staying on relay: %v", err)
				return
			}
			log.Printf("[P2P] negotiate failed, staying on relay: %v", err)
			if !sleepCtx(ctx, backoff) {
				return
			}
			backoff *= 2
			if backoff > maxBackoff {
				backoff = maxBackoff
			}
			continue
		}
		backoff = 2 * time.Second
		if !gc.setDirect(relaySession, d) {
			return
		}
		log.Printf("[P2P] direct QUIC connected, relay kept as control/fallback")

		loopCtx, cancel := context.WithCancel(ctx)
		go func() {
			<-loopCtx.Done()
			_ = d.conn.CloseWithError(0, "closed")
		}()
		gc.acceptDirectStreams(loopCtx, d.conn)
		cancel()
		gc.clearDirect(d)
		d.close()
		log.Printf("[P2P] direct QUIC disconnected, fallback to relay")
		if ctx.Err() != nil || !gc.isCurrentSession(relaySession) {
			return
		}
		if !sleepCtx(ctx, 2*time.Second) {
			return
		}
	}
}

func (gc *GatewayClient) acceptDirectStreams(ctx context.Context, conn *quic.Conn) {
	for {
		st, err := conn.AcceptStream(ctx)
		if err != nil {
			return
		}
		go gc.handleStream(&quicStream{Stream: st})
	}
}

func (gc *GatewayClient) negotiateP2P(ctx context.Context, relaySession *yamux.Session) (*directState, error) {
	gc.mu.Lock()
	addr := gc.addr
	modelCount := len(gc.models)
	gc.mu.Unlock()
	if modelCount == 0 {
		return nil, errors.New("no models registered")
	}

	stunAddrStr, err := resolveStunAddr(addr)
	if err != nil {
		return nil, err
	}
	stunAddr, err := net.ResolveUDPAddr("udp4", stunAddrStr)
	if err != nil {
		return nil, fmt.Errorf("resolve stun %q: %w", stunAddrStr, err)
	}

	udpConn, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4zero, Port: 0})
	if err != nil {
		return nil, fmt.Errorf("udp listen: %w", err)
	}
	success := false
	defer func() {
		if !success {
			_ = udpConn.Close()
		}
	}()

	candidates, err := collectCandidates(udpConn, stunAddr, 2*time.Second)
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, 8)
	if _, err := rand.Read(nonce); err != nil {
		return nil, err
	}
	offer := localtunnel.P2POfferFrame{
		Version:    1,
		Nonce:      nonce,
		Candidates: candidates,
	}

	ctrl, err := relaySession.OpenStream(ctx)
	if err != nil {
		return nil, fmt.Errorf("open p2p control stream: %w", err)
	}
	_ = ctrl.SetDeadline(time.Now().Add(15 * time.Second))
	if err := localtunnel.WriteJSONFrame(ctrl, localtunnel.FrameTypeP2POffer, offer); err != nil {
		_ = ctrl.Close()
		return nil, fmt.Errorf("write p2p offer: %w", err)
	}
	ft, payload, err := localtunnel.ReadTypedFrame(ctrl)
	_ = ctrl.SetDeadline(time.Time{})
	_ = ctrl.Close()
	if err != nil {
		return nil, fmt.Errorf("read p2p answer: %w", err)
	}
	switch ft {
	case localtunnel.FrameTypeError:
		var e localtunnel.ErrorFrame
		if json.Unmarshal(payload, &e) == nil && e.Message != "" {
			return nil, fmt.Errorf("%s", e.Message)
		}
		return nil, errors.New("p2p rejected by server")
	case localtunnel.FrameTypeP2PAnswer:
	default:
		return nil, fmt.Errorf("unexpected p2p answer frame type %d", ft)
	}
	var answer localtunnel.P2PAnswerFrame
	if err := json.Unmarshal(payload, &answer); err != nil {
		return nil, fmt.Errorf("decode p2p answer: %w", err)
	}
	if answer.Error != "" {
		return nil, fmt.Errorf("p2p answer error: %s", answer.Error)
	}
	if !bytes.Equal(answer.Nonce, nonce) {
		return nil, errors.New("p2p nonce mismatch")
	}
	if len(answer.Candidates) == 0 || len(answer.CertFingerprint) != sha256.Size || answer.Token == "" {
		return nil, errors.New("p2p answer incomplete")
	}

	peerAddr, err := punchLoop(ctx, udpConn, answer.Candidates, nonce, 3*time.Second)
	_ = udpConn.SetDeadline(time.Time{})
	if err != nil {
		return nil, fmt.Errorf("p2p punch: %w", err)
	}
	if peerAddr == nil {
		peerAddr, err = net.ResolveUDPAddr("udp4",
			net.JoinHostPort(answer.Candidates[0].IP, strconv.Itoa(answer.Candidates[0].Port)))
		if err != nil {
			return nil, fmt.Errorf("p2p peer addr: %w", err)
		}
	}

	tr := &quic.Transport{Conn: udpConn}
	tlsConf := &tls.Config{
		InsecureSkipVerify: true,
		MinVersion:         tls.VersionTLS13,
		NextProtos:         []string{p2pALPN},
		VerifyPeerCertificate: func(rawCerts [][]byte, _ [][]*x509.Certificate) error {
			if len(rawCerts) == 0 {
				return errors.New("p2p: no server certificate")
			}
			sum := sha256.Sum256(rawCerts[0])
			if !hmac.Equal(sum[:], answer.CertFingerprint) {
				return errors.New("p2p: server certificate fingerprint mismatch")
			}
			return nil
		},
	}
	qctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	conn, err := tr.Dial(qctx, peerAddr, tlsConf, p2pQUICConfig())
	cancel()
	if err != nil {
		_ = tr.Close()
		return nil, fmt.Errorf("p2p quic dial: %w", err)
	}

	// 首条 stream 回传 Answer 中下发的 token（绑定 ProviderID）。
	authStream, err := conn.OpenStreamSync(ctx)
	if err != nil {
		_ = conn.CloseWithError(0, "auth open failed")
		_ = tr.Close()
		return nil, fmt.Errorf("p2p auth stream: %w", err)
	}
	_ = authStream.SetWriteDeadline(time.Now().Add(5 * time.Second))
	if err := localtunnel.WriteJSONFrame(authStream, localtunnel.FrameTypeP2PAuth, localtunnel.P2PAuthFrame{Token: answer.Token}); err != nil {
		_ = authStream.Close()
		_ = conn.CloseWithError(0, "auth write failed")
		_ = tr.Close()
		return nil, fmt.Errorf("p2p auth write: %w", err)
	}
	_ = authStream.Close()

	success = true
	return &directState{conn: conn, tr: tr, udp: udpConn}, nil
}
