.PHONY: build dev clean

# Build the application (Linux with webkit2gtk-4.1)
build:
	CGO_ENABLED=1 wails build -tags webkit2_41

# Development mode
dev:
	CGO_ENABLED=1 wails dev -tags webkit2_41

# Clean build artifacts
clean:
	rm -rf build/bin
