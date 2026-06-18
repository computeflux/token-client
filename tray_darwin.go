//go:build darwin

package main

import (
	"bytes"
	"image"
	"image/png"
	"log"

	"golang.org/x/image/draw"
)

// prepareTrayIcon adds transparent padding around the icon so it fits nicely
// in the macOS menu bar without filling it edge-to-edge.
func prepareTrayIcon(data []byte) []byte {
	const canvasSize = 44
	const pad = 7

	src, err := png.Decode(bytes.NewReader(data))
	if err != nil {
		log.Printf("[TRAY] failed to decode icon: %v", err)
		return data
	}

	dst := image.NewNRGBA(image.Rect(0, 0, canvasSize, canvasSize))
	srcBounds := src.Bounds()
	srcW, srcH := srcBounds.Dx(), srcBounds.Dy()

	// Scale to fit within the padded canvas, keeping aspect ratio.
	maxDim := srcW
	if srcH > maxDim {
		maxDim = srcH
	}
	scale := float64(canvasSize-2*pad) / float64(maxDim)
	drawW := int(float64(srcW) * scale)
	drawH := int(float64(srcH) * scale)
	drawX := (canvasSize - drawW) / 2
	drawY := (canvasSize - drawH) / 2

	draw.BiLinear.Scale(dst, image.Rect(drawX, drawY, drawX+drawW, drawY+drawH),
		src, srcBounds, draw.Over, nil)

	var buf bytes.Buffer
	if err := png.Encode(&buf, dst); err != nil {
		log.Printf("[TRAY] failed to encode icon: %v", err)
		return data
	}

	return buf.Bytes()
}
