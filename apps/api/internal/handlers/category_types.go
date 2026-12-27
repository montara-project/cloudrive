package handlers

import "strings"

var categoryExtension = map[string]string{
	"pdf":     "pdf",
	"doc":     "document",
	"docx":    "document",
	"txt":     "document",
	"md":      "document",
	"rtf":     "document",
	"pages":   "document",
	"odt":     "document",
	"xls":     "spreadsheet",
	"xlsx":    "spreadsheet",
	"csv":     "spreadsheet",
	"numbers": "spreadsheet",
	"ods":     "spreadsheet",
	"ppt":     "presentation",
	"pptx":    "presentation",
	"key":     "presentation",
	"odp":     "presentation",
	"zip":     "archive",
	"rar":     "archive",
	"7z":      "archive",
	"tar":     "archive",
	"gz":      "archive",
	"bz2":     "archive",
	"xz":      "archive",
	"tgz":     "archive",
	"png":     "image",
	"jpg":     "image",
	"jpeg":    "image",
	"gif":     "image",
	"webp":    "image",
	"svg":     "image",
	"heic":    "image",
	"bmp":     "image",
	"avif":    "image",
	"heif":    "image",
	"tif":     "image",
	"tiff":    "image",
	"mp4":     "video",
	"mov":     "video",
	"avi":     "video",
	"mkv":     "video",
	"webm":    "video",
	"m4v":     "video",
	"mpg":     "video",
	"mpeg":    "video",
	"mp3":     "audio",
	"wav":     "audio",
	"ogg":     "audio",
	"flac":    "audio",
	"m4a":     "audio",
	"aac":     "audio",
	"opus":    "audio",
	"js":      "code",
	"jsx":     "code",
	"ts":      "code",
	"tsx":     "code",
	"json":    "code",
	"go":      "code",
	"py":      "code",
	"rb":      "code",
	"rs":      "code",
	"java":    "code",
	"html":    "code",
	"css":     "code",
	"scss":    "code",
	"sh":      "code",
	"yml":     "code",
	"yaml":    "code",
	"toml":    "code",
	"sql":     "code",
	"c":       "code",
	"cpp":     "code",
	"h":       "code",
	"php":     "code",
	"xml":     "code",
}
var categoryMIME = map[string]string{
	"application/pdf":    "pdf",
	"text/plain":         "document",
	"text/markdown":      "document",
	"application/msword": "document",
	"application/rtf":    "document",
	"application/vnd.openxmlformats-officedocument.wordprocessingml.document": "document",
	"application/vnd.oasis.opendocument.text":                                 "document",
	"text/csv":                 "spreadsheet",
	"application/vnd.ms-excel": "spreadsheet",
	"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":         "spreadsheet",
	"application/vnd.oasis.opendocument.spreadsheet":                            "spreadsheet",
	"application/vnd.ms-powerpoint":                                             "presentation",
	"application/vnd.openxmlformats-officedocument.presentationml.presentation": "presentation",
	"application/vnd.oasis.opendocument.presentation":                           "presentation",
	"application/zip":              "archive",
	"application/gzip":             "archive",
	"application/x-tar":            "archive",
	"application/x-7z-compressed":  "archive",
	"application/vnd.rar":          "archive",
	"application/x-rar-compressed": "archive",
	"application/json":             "code",
	"application/javascript":       "code",
	"text/javascript":              "code",
	"text/html":                    "code",
	"text/css":                     "code",
	"application/xml":              "code",
	"text/xml":                     "code",
}
var categoryNative = map[string]string{
	"application/vnd.google-apps.document":     "document",
	"application/vnd.google-apps.spreadsheet":  "spreadsheet",
	"application/vnd.google-apps.presentation": "presentation",
}

// Native Google types override even misleading suffixes. A known suffix
// wins over generic MIME guesses supplied by filesystem connectors.
func fileCategory(name, contentType string) string {
	mime, _, _ := strings.Cut(contentType, ";")
	mime = strings.ToLower(strings.TrimSpace(mime))
	if kind := categoryNative[mime]; kind != "" {
		return kind
	}
	if i := strings.LastIndexByte(name, '.'); i >= 0 {
		if kind := categoryExtension[strings.ToLower(name[i+1:])]; kind != "" {
			return kind
		}
	}
	if kind := categoryMIME[mime]; kind != "" {
		return kind
	}
	major, minor, _ := strings.Cut(mime, "/")
	if minor != "" && (major == "image" || major == "video" || major == "audio") {
		return major
	}
	return "other"
}

var categoryGroups = map[string][]string{
	"gallery":   {"image", "video"},
	"documents": {"pdf", "document", "spreadsheet", "presentation"},
}

func validCategory(kind string) bool {
	switch kind {
	case "gallery", "documents", "image", "video", "pdf", "document", "spreadsheet", "presentation", "audio", "archive", "code", "other":
		return true
	}
	return false
}
