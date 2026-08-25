package semanticrouter

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// buildTestVocab 生成一份小型 vocab.txt：第 i 行对应 id=i。
// 关键 token 按真实 BERT 词表位置放置（[PAD]=0、[UNK]=100、[CLS]=101、[SEP]=102），
// 其余测试 token 从 103 号开始顺序排列。
func buildTestVocab(t *testing.T) string {
	t.Helper()
	tokens := map[int]string{
		0:   "[PAD]",
		100: "[UNK]",
		101: "[CLS]",
		102: "[SEP]",
		103: "hello",
		104: "world",
		105: "walk",
		106: "##ing",
		107: "cafe",
		108: "你",
		109: "好",
		110: "!",
	}
	max := 0
	for i := range tokens {
		if i > max {
			max = i
		}
	}
	lines := make([]string, max+1)
	for i := 0; i <= max; i++ {
		if s, ok := tokens[i]; ok {
			lines[i] = s
		} else {
			lines[i] = fmt.Sprintf("[unused%d]", i)
		}
	}
	path := filepath.Join(t.TempDir(), "vocab.txt")
	if err := os.WriteFile(path, []byte(joinLines(lines)), 0o644); err != nil {
		t.Fatal(err)
	}
	return path
}

func joinLines(lines []string) string {
	out := ""
	for i, l := range lines {
		if i > 0 {
			out += "\n"
		}
		out += l
	}
	return out
}

func loadTestTokenizer(t *testing.T) *bertTokenizer {
	t.Helper()
	tok, err := loadBERTTokenizer(buildTestVocab(t))
	if err != nil {
		t.Fatalf("load vocab: %v", err)
	}
	return tok
}

func idsEqual(a []int64, b ...int64) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func TestBertTokenizerEncodeBasics(t *testing.T) {
	tok := loadTestTokenizer(t)

	cases := []struct {
		name string
		in   string
		want []int64
	}{
		{"小写化+标点切分", "Hello WORLD!", []int64{bertClsID, 103, 104, 110, bertSepID}},
		{"去变音符号", "Héllo", []int64{bertClsID, 103, bertSepID}},
		{"WordPiece 切片", "walking", []int64{bertClsID, 105, 106, bertSepID}},
		{"整词未知 → [UNK]", "zzz", []int64{bertClsID, bertUnkID, bertSepID}},
		{"CJK 单字切分", "你好", []int64{bertClsID, 108, 109, bertSepID}},
		{"空白归一化", "  hello\tworld\n", []int64{bertClsID, 103, 104, bertSepID}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got := tok.Encode(c.in, 32)
			if !idsEqual(got, c.want...) {
				t.Fatalf("Encode(%q) = %v, want %v", c.in, got, c.want)
			}
		})
	}
}

func TestBertTokenizerTruncation(t *testing.T) {
	tok := loadTestTokenizer(t)
	got := tok.Encode("hello world hello world hello world", 5)
	// 截断后必须保留结尾 [SEP]，长度恰为 maxLen
	if len(got) != 5 || got[len(got)-1] != bertSepID || got[0] != bertClsID {
		t.Fatalf("truncated = %v, want len 5 with CLS/SEP kept", got)
	}
}

func TestBertTokenizerLongWordIsUnk(t *testing.T) {
	tok := loadTestTokenizer(t)
	long := ""
	for i := 0; i < maxWordPieceRunes+1; i++ {
		long += "a"
	}
	got := tok.Encode(long, 16)
	if !idsEqual(got, bertClsID, bertUnkID, bertSepID) {
		t.Fatalf("long word = %v, want [CLS],[UNK],[SEP]", got)
	}
}

func TestHashProviderFallback(t *testing.T) {
	t.Setenv("TOKEN_CLIENT_ONNX_DISABLE", "1")
	p := NewONNXProvider(DefaultONNXConfig)
	vec, err := p.Embed("hello world")
	if err != nil {
		t.Fatalf("embed: %v", err)
	}
	if len(vec) != 384 {
		t.Fatalf("dim = %d, want 384", len(vec))
	}
	if norm := vecNorm(vec); norm < 0.99 || norm > 1.01 {
		t.Fatalf("not normalized: %f", norm)
	}
	if p.Backend() != "hash" {
		t.Fatalf("backend = %q, want hash (disabled)", p.Backend())
	}
	// 确定性
	vec2, _ := p.Embed("hello world")
	for i := range vec {
		if vec[i] != vec2[i] {
			t.Fatal("hash provider not deterministic")
		}
	}
	// 空文本返回零向量
	empty, _ := p.Embed("   ")
	if empty[0] != 0 || len(empty) != 384 {
		t.Fatalf("empty text should give zero vector, got len %d head %f", len(empty), empty[0])
	}
}

// TestONNXRealIntegration 走完整链路（下载资产 + 真实推理），需网络与磁盘，默认跳过：
//
//	TOKEN_CLIENT_ONNX_TEST=1 go test -run TestONNXRealIntegration ./app/pkg/semanticrouter/
//
// 可用 TOKEN_CLIENT_ONNX_DIR 指定资产目录避免重复下载。
func TestONNXRealIntegration(t *testing.T) {
	if os.Getenv("TOKEN_CLIENT_ONNX_TEST") == "" {
		t.Skip("set TOKEN_CLIENT_ONNX_TEST=1 to run the full ONNX pipeline")
	}
	p := NewONNXProvider(DefaultONNXConfig)
	if !p.WaitReady(10 * time.Minute) {
		t.Fatalf("ONNX backend not ready (backend=%q)", p.Backend())
	}
	a, err := p.Embed("I forgot my account password")
	if err != nil {
		t.Fatalf("embed: %v", err)
	}
	b, err := p.Embed("how do I reset my password")
	if err != nil {
		t.Fatalf("embed: %v", err)
	}
	c, err := p.Embed("chocolate cake recipe with butter")
	if err != nil {
		t.Fatalf("embed: %v", err)
	}
	if len(a) != 384 || len(b) != 384 || len(c) != 384 {
		t.Fatalf("dims: %d %d %d, want 384", len(a), len(b), len(c))
	}
	sameTopic := float64(dot(a, b))
	otherTopic := float64(dot(a, c))
	t.Logf("cos(password, reset password)=%.3f cos(password, cake)=%.3f backend=%s", sameTopic, otherTopic, p.Backend())
	if p.Backend() != "onnx" {
		t.Fatalf("expected real onnx backend, got %q (init err: check logs)", p.Backend())
	}
	if sameTopic < otherTopic {
		t.Fatalf("semantics inverted: same-topic %.3f < other-topic %.3f", sameTopic, otherTopic)
	}
	if sameTopic < 0.3 {
		t.Fatalf("same-topic similarity too low: %.3f", sameTopic)
	}
}

func dot(x, y []float32) float32 {
	var s float32
	for i := range x {
		s += x[i] * y[i]
	}
	return s // 输入已 L2 归一化，点积即余弦相似度
}
