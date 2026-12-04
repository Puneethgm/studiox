// Package localocr talks to apps/ocr-service — a local, self-hosted OCR
// backend (LiteParse + the OCRia-nano-1 weights, CPU-only, ~8.1M params)
// reached over the internal Docker network, same pattern as
// internal/messaging's wa-web/tg-web bridge calls. Replaces the Knowledge
// Base's old dependency on Mistral's cloud OCR API: no per-studio API key,
// no per-call cost, and customer/studio images never leave our own server.
package localocr

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"strings"
	"time"
)

type Client struct {
	baseURL string
	http    *http.Client
}

// New builds a Client. baseURL is ocr-service's address on the Docker
// network (e.g. "http://ocr-service:8000").
func New(baseURL string) *Client {
	return &Client{
		baseURL: strings.TrimRight(baseURL, "/"),
		http:    &http.Client{Timeout: 30 * time.Second},
	}
}

// OCRImage extracts text from an image (or PDF). filename only needs a
// plausible extension — ocr-service uses it to pick how to decode the
// bytes, not for anything content-addressed.
func (c *Client) OCRImage(ctx context.Context, imageBytes []byte, filename string) (string, error) {
	if c.baseURL == "" {
		return "", fmt.Errorf("local OCR service not configured")
	}

	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	part, err := w.CreateFormFile("file", filename)
	if err != nil {
		return "", fmt.Errorf("build multipart body: %w", err)
	}
	if _, err := part.Write(imageBytes); err != nil {
		return "", fmt.Errorf("write multipart body: %w", err)
	}
	if err := w.Close(); err != nil {
		return "", fmt.Errorf("close multipart body: %w", err)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+"/ocr", &buf)
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", w.FormDataContentType())

	resp, err := c.http.Do(req)
	if err != nil {
		return "", fmt.Errorf("ocr-service http: %w", err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)

	if resp.StatusCode >= 300 {
		var parsed struct {
			Detail string `json:"detail"`
		}
		_ = json.Unmarshal(body, &parsed)
		if parsed.Detail != "" {
			return "", fmt.Errorf("ocr failed: %s", parsed.Detail)
		}
		return "", fmt.Errorf("ocr-service HTTP %d", resp.StatusCode)
	}

	var parsed struct {
		Text string `json:"text"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return "", fmt.Errorf("decode ocr-service response: %w", err)
	}
	return parsed.Text, nil
}
