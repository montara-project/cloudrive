package connectors

import (
	"encoding/json"
	"strings"
)

// Settings are public to workspace members. Keep credentials in the vault.
func ValidSettings(protocol string, raw json.RawMessage) bool {
	if len(raw) == 0 {
		return true
	}
	var obj map[string]any
	if json.Unmarshal(raw, &obj) != nil || obj == nil || !ValidRootSetting(protocol, raw) {
		return false
	}
	for k, v := range obj {
		if text, ok := v.(string); ok && strings.HasPrefix(text, "REPLACE_") {
			return false
		}
		switch strings.ToLower(k) {
		case "credentials", "password", "access_key_id", "secret_access_key", "auth", "token", "access_token", "refresh_token", "client_secret", "session_token", "endpoint", "subfolder", "username", "email":
			return false
		case "root_prefix", "root_item_id", "root_folder_id", "root_path", "bucket", "region", "share", "drive_id":
			if _, ok := v.(string); !ok {
				return false
			}
		case "secure", "tls_skip_verify":
			if _, ok := v.(bool); !ok {
				return false
			}
		}
	}
	return true
}

// Validate the effective configuration without making network requests.
func ValidStaticConfig(protocol string, account AccountInput, raw []byte) bool {
	var c Credentials
	if json.Unmarshal(raw, &c) != nil || len(c) == 0 {
		return false
	}
	for _, key := range []string{"host", "share", "endpoint", "bucket", "region"} {
		if strings.HasPrefix(c.string(key), "REPLACE_") {
			return false
		}
	}
	var err error
	switch protocol {
	case "s3_compatible":
		_, err = newS3Connector(account, c)
	case "smb":
		_, err = newSMBConnector(account, c, "")
	}
	return err == nil
}
