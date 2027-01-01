// Mirrors dtos.ConnectAuthorizeRequest.
export type ConnectAuthorizeDto = {
  client_id: string
  redirect_uri: string
  code_challenge: string
  workspace_id: string
  storage_account_id: string
}
