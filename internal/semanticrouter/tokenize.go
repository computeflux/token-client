package semanticrouter

import "strings"

// tokenize 中英混合分词：
//   - 拉丁字母/数字串 → 整段小写作为一个词
//   - CJK 字符 → 单字 + 相邻二元组（无需分词器即可捕获中文短语）
//   - 相邻不同语种之间天然断词
func tokenize(s string) []string {
	s = strings.ToLower(s)
	runes := []rune(s)

	var tokens []string
	var latin strings.Builder
	cjk := make([]rune, 0, 8)

	flush := func() {
		if latin.Len() > 0 {
			tokens = append(tokens, latin.String())
			latin.Reset()
		}
		if len(cjk) > 0 {
			for i, r := range cjk {
				tokens = append(tokens, string(r)) // 单字
				if i+1 < len(cjk) {
					tokens = append(tokens, string(cjk[i])+string(cjk[i+1])) // 二元组
				}
			}
			cjk = cjk[:0]
		}
	}

	for _, r := range runes {
		switch {
		case (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9'):
			if len(cjk) > 0 {
				flush()
			}
			latin.WriteRune(r)
		case isCJK(r):
			if latin.Len() > 0 {
				flush()
			}
			cjk = append(cjk, r)
		default:
			flush() // 空格、标点等一律断词
		}
	}
	flush()
	return tokens
}

// isCJK 中日韩表意文字、假名、谚文。
func isCJK(r rune) bool {
	switch {
	case r >= 0x4E00 && r <= 0x9FFF: // CJK Unified Ideographs
		return true
	case r >= 0x3400 && r <= 0x4DBF: // CJK Ext A
		return true
	case r >= 0xF900 && r <= 0xFAFF: // CJK Compatibility Ideographs
		return true
	case r >= 0x3040 && r <= 0x30FF: // Hiragana + Katakana
		return true
	case r >= 0xAC00 && r <= 0xD7AF: // Hangul
		return true
	}
	return false
}

func hasCJK(s string) bool {
	for _, r := range s {
		if isCJK(r) {
			return true
		}
	}
	return false
}
