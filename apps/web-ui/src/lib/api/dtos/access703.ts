export type Scope703 = { wsId: string; account: string }
export type Entry703 = { id: string; name: string; mimeType?: string; driveId?: string }
export type Page703 = {
  drives?: Entry703[]
  files?: Entry703[]
  nextPageToken?: string
  incompleteSearch?: boolean
}
export type Permission703 = {
  id: string
  type: string
  role: string
  displayName?: string
  emailAddress?: string
  domain?: string
  pendingOwner?: boolean
  deleted?: boolean
  self?: boolean
  direct?: boolean
  allowFileDiscovery?: boolean
}
export type Item703 = Entry703 & {
  webViewLink?: string
  parents?: string[]
  ownedByMe: boolean
  ownerRole: boolean
  restricted?: boolean
  incoming?: boolean
  permissions: Permission703[] | null
  unavailable?: boolean
  capabilities: {
    canShare: boolean
    canManageMembers: boolean
    canAddChildren: boolean
    canListChildren: boolean
    canRename: boolean
    canTrash: boolean
    canRenameDrive: boolean
    canDeleteDrive: boolean
    canMoveItemWithinDrive: boolean
  }
}
export type Change703 = {
  action:
    | 'invite'
    | 'link'
    | 'update'
    | 'remove'
    | 'transfer'
    | 'offer'
    | 'cancel'
    | 'accept'
    | 'folder'
    | 'rename'
    | 'trash'
    | 'move'
    | 'createDrive'
    | 'deleteDrive'
  id?: string
  name?: string
  email?: string
  role?: string
  permission?: string
  previous?: string
  parent?: string
  destination?: string
  confirm: string
}
