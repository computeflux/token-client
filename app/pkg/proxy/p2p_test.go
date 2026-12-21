package proxy

import (
	"bytes"
	"context"
	"encoding/binary"
	"net"
	"testing"
	"time"

	localtunnel "token-wails/app/pkg/localtunnel"
)

func startTestStun(t *testing.T) *net.UDPAddr {
	t.Helper()
	pc, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1), Port: 0})
	if err != nil {
		t.Fatalf("stun listen: %v", err)
	}
	t.Cleanup(func() { _ = pc.Close() })
	go func() {
		buf := make([]byte, 1500)
		for {
			n, src, err := pc.ReadFromUDP(buf)
			if err != nil {
				return
			}
			resp, ok := testStunResponse(buf[:n], src)
			if !ok {
				continue
			}
			_, _ = pc.WriteToUDP(resp, src)
		}
	}()
	return pc.LocalAddr().(*net.UDPAddr)
}

func testStunResponse(req []byte, src *net.UDPAddr) ([]byte, bool) {
	if len(req) < 20 ||
		binary.BigEndian.Uint16(req[0:2]) != 0x0001 ||
		binary.BigEndian.Uint32(req[4:8]) != p2pStunMagicCookie {
		return nil, false
	}
	v4 := src.IP.To4()
	if v4 == nil {
		return nil, false
	}
	resp := make([]byte, 20+4+8)
	binary.BigEndian.PutUint16(resp[0:2], 0x0101)
	binary.BigEndian.PutUint16(resp[2:4], 12)
	binary.BigEndian.PutUint32(resp[4:8], p2pStunMagicCookie)
	copy(resp[8:20], req[8:20])
	binary.BigEndian.PutUint16(resp[20:22], p2pStunAttrXorAddr)
	binary.BigEndian.PutUint16(resp[22:24], 8)
	resp[25] = 0x01
	binary.BigEndian.PutUint16(resp[26:28], uint16(src.Port)^uint16(p2pStunMagicCookie>>16))
	cookie := make([]byte, 4)
	binary.BigEndian.PutUint32(cookie, p2pStunMagicCookie)
	for i := 0; i < 4; i++ {
		resp[28+i] = v4[i] ^ cookie[i]
	}
	return resp, true
}

func TestStunQueryAndParse(t *testing.T) {
	stunAddr := startTestStun(t)
	pc, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1), Port: 0})
	if err != nil {
		t.Fatalf("udp listen: %v", err)
	}
	defer pc.Close()

	cand, err := queryStun(pc, stunAddr, 2*time.Second)
	if err != nil {
		t.Fatalf("queryStun: %v", err)
	}
	local := pc.LocalAddr().(*net.UDPAddr)
	if cand.Port != local.Port {
		t.Fatalf("mapped port=%d want %d", cand.Port, local.Port)
	}
	if cand.IP != local.IP.String() {
		t.Fatalf("mapped ip=%s want %s", cand.IP, local.IP.String())
	}
}

func TestResolveStunAddr(t *testing.T) {
	got, err := resolveStunAddr("test-api.computeflux.ai:19000")
	if err != nil || got != "test-api.computeflux.ai:19001" {
		t.Fatalf("default stun addr=%q err=%v", got, err)
	}
	t.Setenv("TOKEN_CLIENT_P2P_STUN", "1.2.3.4:29001")
	got, err = resolveStunAddr("whatever:19000")
	if err != nil || got != "1.2.3.4:29001" {
		t.Fatalf("override stun addr=%q err=%v", got, err)
	}
}

func TestPunchLoop(t *testing.T) {
	a, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1), Port: 0})
	if err != nil {
		t.Fatalf("listen a: %v", err)
	}
	defer a.Close()
	b, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1), Port: 0})
	if err != nil {
		t.Fatalf("listen b: %v", err)
	}
	defer b.Close()

	nonce := []byte("abcdefgh")
	reqPkt := punchPacket(p2pMagicRequest, nonce)
	replyPkt := punchPacket(p2pMagicReply, nonce)
	go func() {
		buf := make([]byte, 1500)
		_ = b.SetReadDeadline(time.Now().Add(3 * time.Second))
		for {
			n, src, err := b.ReadFromUDP(buf)
			if err != nil {
				return
			}
			if bytes.Equal(buf[:n], reqPkt) {
				_, _ = b.WriteToUDP(replyPkt, src)
				return
			}
		}
	}()

	bAddr := b.LocalAddr().(*net.UDPAddr)
	got, err := punchLoop(context.Background(), a, []localtunnel.Candidate{
		{IP: bAddr.IP.String(), Port: bAddr.Port},
	}, nonce, 2*time.Second)
	if err != nil {
		t.Fatalf("punchLoop: %v", err)
	}
	if got == nil || got.Port != bAddr.Port {
		t.Fatalf("peer addr=%v want port %d", got, bAddr.Port)
	}
}
