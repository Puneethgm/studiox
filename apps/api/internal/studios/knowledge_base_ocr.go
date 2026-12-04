package studios

import (
	"io"
	"mime"
	"net/http"
	"path/filepath"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/projectx/api/internal/platform/httpx"
)

var ocrAllowedExt = map[string]bool{
	".jpg": true, ".jpeg": true, ".png": true, ".webp": true,
}

// OCRKnowledgeBaseImage godoc
//
//	@Summary		Extract text from an image for the Knowledge Base
//	@Description	Runs local OCR (LiteParse + OCRia-nano-1, self-hosted — see internal/integrations/localocr) on an uploaded image and returns the extracted text. Does NOT save anything to the knowledge base or trigger embedding — this is the review step; the admin confirms the (editable) text client-side before it's added via the normal knowledge-base save, which is what actually triggers embedding.
//	@Tags			Knowledge Base
//	@Security		CookieAuth
//	@Accept			multipart/form-data
//	@Produce		json
//	@Param			studioId	path		string	true	"Studio ID"
//	@Param			file		formData	file	true	"Image to OCR (jpg/jpeg/png/webp)"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		400			{object}	httpx.ErrorResponse	"unsupported file type or missing file"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Failure		502			{object}	httpx.ErrorResponse	"OCR request failed"
//	@Router			/api/v1/studios/{studioId}/knowledge-base/ocr [post]
func (h *Handler) OCRKnowledgeBaseImage(w http.ResponseWriter, r *http.Request) {
	studioID, err := uuid.Parse(chi.URLParam(r, "studioId"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}

	const maxSize = 20 << 20 // 20 MB
	r.Body = http.MaxBytesReader(w, r.Body, maxSize)
	if err := r.ParseMultipartForm(maxSize); err != nil { // #nosec G120 -- r.Body is wrapped with http.MaxBytesReader just above, which already caps total body size; this rule can't see that
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "file too large or bad multipart form")
		return
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "missing file field")
		return
	}
	defer file.Close()

	ext := strings.ToLower(filepath.Ext(header.Filename))
	contentType := header.Header.Get("Content-Type")
	if ext == "" {
		exts, _ := mime.ExtensionsByType(contentType)
		if len(exts) > 0 {
			ext = strings.ToLower(exts[0])
		}
	}
	if !ocrAllowedExt[ext] {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "unsupported file type — only jpg/jpeg/png/webp images can be OCR'd")
		return
	}
	if contentType == "" {
		contentType = "image/" + strings.TrimPrefix(ext, ".")
	}

	imageBytes, err := io.ReadAll(file)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "failed to read uploaded file")
		return
	}

	if h.ocrClient == nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "OCR service not configured")
		return
	}

	text, err := h.ocrClient.OCRImage(r.Context(), imageBytes, header.Filename)
	if err != nil {
		httpx.WriteError(w, http.StatusBadGateway, "ocr_failed", "Text extraction failed: "+err.Error())
		return
	}

	// A dense layout (a class-schedule grid, a table) often comes back from
	// raw OCR with misread words and lost structure — an LLM pass can fix
	// obvious misreads using context a plain OCR model can't. Best-effort:
	// if this fails or isn't configured, the admin still gets the raw OCR
	// text to review/edit rather than an error.
	if h.llmGateway != nil && strings.TrimSpace(text) != "" {
		prompt := "The following is raw OCR output from an image (it may be a schedule, table, flyer, or document). " +
			"Raw OCR of a dense layout is genuinely messy: misread words, duplicated/overlapping fragments from a " +
			"background image, and short meaningless letter clusters that are scanner noise, not real content " +
			"(e.g. \"ASAg IRA\", \"iAg\", \"REF\", \"RED\", \"OBEFOAM\", \"FEPORN\", \"ARA\", \"BEC\", \"BFORN\" are noise — " +
			"discard fragments like these, don't preserve them verbatim just to be safe).\n\n" +
			"Reconstruct it into clean, accurate, readable text: fix obvious OCR misreads using context (e.g. " +
			"\"GLUTESARME\" -> \"Glutes + Arms\", \"TOTAL LOWEA\" -> \"Total Lower\"), discard noise fragments, and restore " +
			"structure (e.g. rebuild a schedule grid as a clear day-by-day list). This is an active rewrite, not a " +
			"copy — the result should read nothing like the raw input's garbled layout.\n\n" +
			"The one thing you must NOT do: invent a real entry (a date, a class, a row) that isn't backed by anything " +
			"in the source. Cleaning up noise and misreads is expected and required; adding a new date/entry/row that " +
			"has no corresponding text in the source at all is not allowed — if the source data ends partway through a " +
			"week/table/list, your output ends there too, even if it looks incomplete.\n\n" +
			"Output PLAIN TEXT ONLY — this is displayed as-is in a plain text box, not rendered as markdown and not shown " +
			"in a monospace/fixed-width font. Do not use markdown syntax (**bold**, # headings, --- separators, | table " +
			"pipes, etc). Do NOT attempt to recreate a grid/table's column alignment using spaces — spacing that lines " +
			"up visually in your output will NOT line up when displayed, since the font isn't fixed-width; any " +
			"multi-column layout will render as ragged, misaligned text. Instead, format every entry as exactly ONE " +
			"LINE per date, in the form \"Date: Class name — details\" (e.g. \"Oct 26: Original — Legs + Pull\"), one " +
			"after another down the page — never multiple dates sharing a line, never a date and its details split " +
			"across separate lines. Output only the cleaned text, no commentary.\n\n" + text
		if cleaned, _, cleanErr := h.llmGateway.Complete(r.Context(), "ocr_cleanup", studioID, prompt); cleanErr == nil && strings.TrimSpace(cleaned) != "" {
			text = cleaned
		}
	}

	httpx.JSON(w, http.StatusOK, map[string]any{"text": text})
}
