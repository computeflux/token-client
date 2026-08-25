package semanticrouter

import (
	"bufio"
	"fmt"
	"os"
	"strings"
	"unicode"
	"unicode/utf8"

	"golang.org/x/text/unicode/norm"
)

// BERT WordPiece 分词器（bert-base-uncased 规范）。
// all-MiniLM-L6-v2 与 bert-base-uncased 使用同一份 vocab.txt（30522 词），小写化 + 去变音符号。
// 处理流程与 HuggingFace BertTokenizer(do_lower_case=true) 一致：
//  1. 清洗控制字符，\t\n\r 转空格
//  2. CJK 字符两侧补空格
//  3. 小写化并去除变音符号（NFD 分解后丢弃 Mn 类别）
//  4. 按空白切分，再按标点逐字符切开
//  5. WordPiece 贪心最长匹配；整词任一片段缺失 → [UNK]
const (
	bertUnkToken = "[UNK]"
	bertUnkID    = 100
	bertClsID    = 101
	bertSepID    = 102

	maxWordPieceRunes = 100 // 单个「词」超过此长度直接判 [UNK]，与官方实现一致
)

type bertTokenizer struct {
	vocab map[string]int
}

// loadBERTTokenizer 从 vocab.txt 加载词表（第 i 行对应 id=i）。
func loadBERTTokenizer(path string) (*bertTokenizer, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, fmt.Errorf("打开词表: %w", err)
	}
	defer f.Close()

	vocab := make(map[string]int, 30522)
	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 0, 64*1024), 1024*1024)
	id := 0
	for sc.Scan() {
		tok := strings.TrimSuffix(sc.Text(), "\r")
		if _, dup := vocab[tok]; !dup {
			vocab[tok] = id
		}
		id++
	}
	if err := sc.Err(); err != nil {
		return nil, fmt.Errorf("读取词表: %w", err)
	}
	return &bertTokenizer{vocab: vocab}, nil
}

// Encode 编码为 [CLS] token... [SEP] 的 id 序列；超过 maxLen 时截断（保留结尾 [SEP]）。
func (t *bertTokenizer) Encode(text string, maxLen int) []int64 {
	if maxLen < 3 {
		maxLen = 3
	}
	ids := make([]int64, 1, maxLen)
	ids[0] = bertClsID
	for _, w := range basicTokenize(text) {
		for _, piece := range t.wordPiece(w) {
			if len(ids) >= maxLen-1 {
				break
			}
			if idv, ok := t.vocab[piece]; ok {
				ids = append(ids, int64(idv))
			} else {
				ids = append(ids, bertUnkID)
			}
		}
		if len(ids) >= maxLen-1 {
			break
		}
	}
	return append(ids, bertSepID)
}

// wordPiece 贪心最长匹配；返回形如 ["un", "##believ", "##able"] 的片段。
func (t *bertTokenizer) wordPiece(word string) []string {
	runes := []rune(word)
	if len(runes) > maxWordPieceRunes {
		return []string{bertUnkToken}
	}
	out := make([]string, 0, len(runes))
	for start := 0; start < len(runes); {
		end := len(runes)
		matched := ""
		for start < end {
			sub := string(runes[start:end])
			if start > 0 {
				sub = "##" + sub
			}
			if _, ok := t.vocab[sub]; ok {
				matched = sub
				break
			}
			end--
		}
		if matched == "" {
			return []string{bertUnkToken}
		}
		out = append(out, matched)
		start = end
	}
	return out
}

// basicTokenize BERT BasicTokenizer：清洗 → CJK 补空格 → 小写 → 去重音 → 空白/标点切分。
func basicTokenize(text string) []string {
	var b strings.Builder
	b.Grow(len(text) + 16)
	for _, r := range text {
		switch {
		case r == 0 || r == unicode.ReplacementChar || r == 0x7f || (r < 0x20 && r != '\t' && r != '\n' && r != '\r'):
			continue // 控制字符直接丢弃
		case r == '\t' || r == '\n' || r == '\r':
			b.WriteRune(' ')
		case isCJKIdeograph(r):
			b.WriteRune(' ')
			b.WriteRune(r)
			b.WriteRune(' ')
		default:
			b.WriteRune(r)
		}
	}
	s := stripAccents(strings.ToLower(b.String()))

	words := make([]string, 0, 32)
	var cur strings.Builder
	flush := func() {
		if cur.Len() > 0 {
			words = append(words, cur.String())
			cur.Reset()
		}
	}
	for _, r := range s {
		switch {
		case unicode.IsSpace(r):
			flush()
		case isBertPunct(r):
			flush()
			words = append(words, string(r))
		default:
			cur.WriteRune(r)
		}
	}
	flush()
	return words
}

func stripAccents(s string) string {
	if isASCII(s) {
		return s // 纯 ASCII 无变音符号可去，跳过归一化开销
	}
	var b strings.Builder
	b.Grow(len(s))
	for _, r := range norm.NFD.String(s) {
		if unicode.Is(unicode.Mn, r) {
			continue
		}
		b.WriteRune(r)
	}
	return b.String()
}

func isASCII(s string) bool {
	for i := 0; i < len(s); i++ {
		if s[i] >= utf8.RuneSelf {
			return false
		}
	}
	return true
}

// isCJKIdeograph 判断是否 CJK 表意文字（含扩展区），官方 BasicTokenizer 同款范围。
func isCJKIdeograph(r rune) bool {
	switch {
	case r >= 0x4E00 && r <= 0x9FFF: // CJK 统一表意文字
		return true
	case r >= 0x3400 && r <= 0x4DBF: // 扩展 A
		return true
	case r >= 0xF900 && r <= 0xFAFF: // 兼容表意文字
		return true
	case r >= 0x20000 && r <= 0x2CEAF: // 扩展 B~E
		return true
	}
	return false
}

// isBertPunct 官方 _is_punctuation：ASCII 符号区段 + Unicode P* 类别。
func isBertPunct(r rune) bool {
	if r < 128 {
		return (r >= 33 && r <= 47) || (r >= 58 && r <= 64) ||
			(r >= 91 && r <= 96) || (r >= 123 && r <= 126)
	}
	return unicode.IsPunct(r)
}
