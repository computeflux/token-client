package semanticrouter

import (
	"archive/tar"
	"archive/zip"
	"compress/gzip"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

// 内嵌 ONNX 后端的模型资产（all-MiniLM-L6-v2 int8 量化版，~23MB）。
// 哈希取自发布方：模型来自 HuggingFace LFS oid，运行库来自 GitHub Release 的官方 digest。
const (
	onnxModelVersion = "1.29.0" // onnxruntime 运行库版本（须与 onnxruntime_go 的 C API 版本匹配）

	minilmModelURL   = "https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/main/onnx/model_quantized.onnx"
	minilmModelSHA   = "afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1"
	minilmModelBytes = 22972370

	minilmVocabURL   = "https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2/resolve/main/vocab.txt"
	minilmVocabSHA   = "07eced375cec144d27c900241f3e339478dec958f92fddbc551f295c992038a3"
	minilmVocabBytes = 231508
)

// ortLibInfo 当前平台的 onnxruntime 运行库描述。
type ortLibInfo struct {
	archiveURL string // 官方 Release 归档下载地址
	archiveSHA string // 归档整体 sha256
	innerPath  string // 库文件在归档内的路径
	fileName   string // 落盘后的文件名
}

func ortLibrary() (*ortLibInfo, error) {
	v := onnxModelVersion
	switch runtime.GOOS {
	case "linux":
		lib := "libonnxruntime.so." + v
		switch runtime.GOARCH {
		case "amd64":
			return &ortLibInfo{
				archiveURL: fmt.Sprintf("https://github.com/microsoft/onnxruntime/releases/download/v%s/onnxruntime-linux-x64-%s.tgz", v, v),
				archiveSHA: "c3fddc4f139a045b0c4902c57410f0694f1c2fdf9b6939fbe38b1aeae7cd14ba",
				innerPath:  "onnxruntime-linux-x64-" + v + "/lib/" + lib,
				fileName:   lib,
			}, nil
		case "arm64":
			return &ortLibInfo{
				archiveURL: fmt.Sprintf("https://github.com/microsoft/onnxruntime/releases/download/v%s/onnxruntime-linux-aarch64-%s.tgz", v, v),
				archiveSHA: "e1799098ebc054b370f6176a450f158720f297818c613e5dc99b92e2ec82346f",
				innerPath:  "onnxruntime-linux-aarch64-" + v + "/lib/" + lib,
				fileName:   lib,
			}, nil
		}
	case "darwin":
		if runtime.GOARCH == "arm64" {
			lib := "libonnxruntime." + v + ".dylib"
			return &ortLibInfo{
				archiveURL: fmt.Sprintf("https://github.com/microsoft/onnxruntime/releases/download/v%s/onnxruntime-osx-arm64-%s.tgz", v, v),
				archiveSHA: "d0706fc34f315d8c88639d0a8c81f2e09e815f282cabed3493c06a054352cf92",
				innerPath:  "onnxruntime-osx-arm64-" + v + "/lib/" + lib,
				fileName:   lib,
			}, nil
		}
	case "windows":
		if runtime.GOARCH == "amd64" || runtime.GOARCH == "arm64" {
			arch := "x64"
			sha := "c9b4b7086b529ad814f428c1bad028e20a25d7dc0699836775faace4ab5b78b2"
			if runtime.GOARCH == "arm64" {
				arch = "arm64"
				sha = "a094a49c3ced0f9fca554647cc7566ae99d93a63a8ce6bf47795661c2de7608e"
			}
			return &ortLibInfo{
				archiveURL: fmt.Sprintf("https://github.com/microsoft/onnxruntime/releases/download/v%s/onnxruntime-win-%s-%s.zip", v, arch, v),
				archiveSHA: sha,
				innerPath:  "onnxruntime-win-" + arch + "-" + v + "/lib/onnxruntime.dll",
				fileName:   "onnxruntime.dll",
			}, nil
		}
	}
	return nil, fmt.Errorf("平台 %s/%s 暂无预编译 onnxruntime 运行库", runtime.GOOS, runtime.GOARCH)
}

// onnxAssetsDir 资产目录：默认 UserConfigDir/token-client/models/all-MiniLM-L6-v2，
// 可用 TOKEN_CLIENT_ONNX_DIR 覆盖。与应用其余配置的目录约定保持一致。
func onnxAssetsDir() string {
	if d := strings.TrimSpace(os.Getenv("TOKEN_CLIENT_ONNX_DIR")); d != "" {
		return d
	}
	base, err := os.UserConfigDir()
	if err != nil {
		base = os.TempDir()
	}
	return filepath.Join(base, "token-client", "models", "all-MiniLM-L6-v2")
}

// ensureONNXAssets 确保运行库 / 模型 / 词表就绪，返回各自路径。
func ensureONNXAssets() (libPath, modelPath, vocabPath string, err error) {
	dir := onnxAssetsDir()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", "", "", fmt.Errorf("创建资产目录: %w", err)
	}

	modelPath = filepath.Join(dir, "model_quantized.onnx")
	if err := ensureDownloaded(minilmModelURL, modelPath, minilmModelBytes, minilmModelSHA); err != nil {
		return "", "", "", fmt.Errorf("获取模型文件: %w", err)
	}
	vocabPath = filepath.Join(dir, "vocab.txt")
	if err := ensureDownloaded(minilmVocabURL, vocabPath, minilmVocabBytes, minilmVocabSHA); err != nil {
		return "", "", "", fmt.Errorf("获取词表文件: %w", err)
	}

	// 允许用环境变量指定本地已有运行库（离线打包场景）
	if p := strings.TrimSpace(os.Getenv("TOKEN_CLIENT_ONNX_LIB")); p != "" {
		if info, e := os.Stat(p); e == nil && !info.IsDir() && info.Size() > 1<<20 {
			return p, modelPath, vocabPath, nil
		}
		return "", "", "", fmt.Errorf("TOKEN_CLIENT_ONNX_LIB=%s 不存在或过小", p)
	}

	info, err := ortLibrary()
	if err != nil {
		return "", "", "", err
	}
	libPath = filepath.Join(dir, info.fileName)
	st, statErr := os.Stat(libPath)
	switch {
	case statErr == nil && st.Size() > 1<<20:
		return libPath, modelPath, vocabPath, nil // 已就绪
	case statErr == nil:
		os.Remove(libPath) // 残留的不完整文件，删掉重下
	}
	if err := downloadAndExtract(info.archiveURL, info.archiveSHA, info.innerPath, libPath); err != nil {
		return "", "", "", fmt.Errorf("获取 onnxruntime 运行库: %w", err)
	}
	log.Printf("[SEMANTIC] onnxruntime 运行库就绪: %s", libPath)
	return libPath, modelPath, vocabPath, nil
}

// assetsPresentOnDisk 快速检查三件资产是否已在本地（不校验哈希，只看大小）。
// 用于决定「同步加载」还是「后台下载」，避免请求线程等待网络。
func assetsPresentOnDisk() bool {
	dir := onnxAssetsDir()
	ok := func(p string, minSize int64) bool {
		st, err := os.Stat(p)
		return err == nil && st.Size() >= minSize
	}
	if !ok(filepath.Join(dir, "model_quantized.onnx"), minilmModelBytes/2) ||
		!ok(filepath.Join(dir, "vocab.txt"), minilmVocabBytes/2) {
		return false
	}
	if p := strings.TrimSpace(os.Getenv("TOKEN_CLIENT_ONNX_LIB")); p != "" {
		return ok(p, 1<<20)
	}
	info, err := ortLibrary()
	if err != nil {
		return false
	}
	return ok(filepath.Join(dir, info.fileName), 1<<20)
}

var assetHTTPClient = &http.Client{Timeout: 15 * time.Minute}

// ensureDownloaded 文件存在且大小合理则跳过，否则下载并做 sha256 校验（原子落盘）。
func ensureDownloaded(url, dest string, wantSize int64, wantSHA string) error {
	if st, err := os.Stat(dest); err == nil && !st.IsDir() &&
		((wantSize > 0 && st.Size() == wantSize) || st.Size() > 1024) {
		return nil
	}
	return downloadFile(url, dest, wantSize, wantSHA)
}

func downloadFile(url, dest string, wantSize int64, wantSHA string) error {
	log.Printf("[SEMANTIC] 开始下载 %s -> %s", url, dest)
	start := time.Now()

	resp, err := assetHTTPClient.Get(url)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("HTTP %d", resp.StatusCode)
	}

	h := sha256.New()
	tmp := dest + ".part"
	f, err := os.Create(tmp)
	if err != nil {
		return err
	}
	written, copyErr := io.Copy(io.MultiWriter(f, h), resp.Body)
	closeErr := f.Close()
	if copyErr != nil {
		os.Remove(tmp)
		return copyErr
	}
	if closeErr != nil {
		os.Remove(tmp)
		return closeErr
	}
	if written < 1024 {
		os.Remove(tmp)
		return fmt.Errorf("文件过小 (%d bytes)", written)
	}
	if wantSize > 0 && written != wantSize {
		os.Remove(tmp)
		return fmt.Errorf("大小不符: got %d, want %d", written, wantSize)
	}
	if wantSHA != "" && hex.EncodeToString(h.Sum(nil)) != wantSHA {
		os.Remove(tmp)
		return errors.New("sha256 校验失败")
	}
	if err := os.Rename(tmp, dest); err != nil {
		os.Remove(tmp)
		return err
	}
	log.Printf("[SEMANTIC] 下载完成 (%d bytes, %.1fs): %s", written, time.Since(start).Seconds(), dest)
	return nil
}

// downloadAndExtract 下载归档到临时文件 → sha256 校验 → 抽取 innerPath 单个文件到 dest。
func downloadAndExtract(archiveURL, archiveSHA, innerPath, dest string) error {
	tmpArchive := dest + ".archive.part"
	if err := downloadTo(archiveURL, tmpArchive, archiveSHA); err != nil {
		os.Remove(tmpArchive)
		return err
	}
	defer os.Remove(tmpArchive)

	tmpOut := dest + ".part"
	var extractErr error
	if strings.HasSuffix(archiveURL, ".zip") {
		extractErr = extractFromZip(tmpArchive, innerPath, tmpOut)
	} else {
		extractErr = extractFromTGZ(tmpArchive, innerPath, tmpOut)
	}
	if extractErr != nil {
		os.Remove(tmpOut)
		return extractErr
	}
	if err := os.Chmod(tmpOut, 0o755); err != nil && runtime.GOOS != "windows" {
		os.Remove(tmpOut)
		return err
	}
	if err := os.Rename(tmpOut, dest); err != nil {
		os.Remove(tmpOut)
		return err
	}
	return nil
}

func downloadTo(url, dest, wantSHA string) error {
	resp, err := assetHTTPClient.Get(url)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	h := sha256.New()
	f, err := os.Create(dest)
	if err != nil {
		return err
	}
	written, copyErr := io.Copy(io.MultiWriter(f, h), resp.Body)
	closeErr := f.Close()
	if copyErr != nil || closeErr != nil {
		os.Remove(dest)
		if copyErr != nil {
			return copyErr
		}
		return closeErr
	}
	if hex.EncodeToString(h.Sum(nil)) != wantSHA {
		return errors.New("归档 sha256 校验失败")
	}
	log.Printf("[SEMANTIC] 运行库归档下载完成 (%d bytes): %s", written, url)
	return nil
}

func extractFromTGZ(archivePath, innerPath, dest string) error {
	f, err := os.Open(archivePath)
	if err != nil {
		return err
	}
	defer f.Close()
	gz, err := gzip.NewReader(f)
	if err != nil {
		return err
	}
	defer gz.Close()

	tr := tar.NewReader(gz)
	for {
		hdr, err := tr.Next()
		if err == io.EOF {
			break
		}
		if err != nil {
			return err
		}
		if hdr.Typeflag != tar.TypeReg {
			continue
		}
		if hdr.Name != innerPath && path.Base(hdr.Name) != path.Base(innerPath) {
			continue
		}
		out, err := os.Create(dest)
		if err != nil {
			return err
		}
		if _, err := io.Copy(out, tr); err != nil {
			out.Close()
			return err
		}
		return out.Close()
	}
	return fmt.Errorf("归档中未找到 %s", innerPath)
}

func extractFromZip(archivePath, innerPath, dest string) error {
	zr, err := zip.OpenReader(archivePath)
	if err != nil {
		return err
	}
	defer zr.Close()
	for _, zf := range zr.File {
		if zf.Name != innerPath && path.Base(zf.Name) != path.Base(innerPath) {
			continue
		}
		rc, err := zf.Open()
		if err != nil {
			return err
		}
		out, err := os.Create(dest)
		if err != nil {
			rc.Close()
			return err
		}
		if _, err := io.Copy(out, rc); err != nil {
			out.Close()
			rc.Close()
			return err
		}
		out.Close()
		rc.Close()
		return nil
	}
	return fmt.Errorf("归档中未找到 %s", innerPath)
}
