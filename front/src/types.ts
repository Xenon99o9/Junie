export type CardType = "text" | "image" | "image_text" | "sticker" | "frame"

export type CardShape = "rect" | "diamond" | "pill" | "circle"

export type FontFamily =
  | "sans"
  | "serif"
  | "mono"
  | "cursive"
  | "display"
  | "rounded"
  | "elegant"
  | "condensed"

export type BackgroundPattern = "dots" | "grid" | "none"

export type WireStyle = "curved" | "straight" | "dashed"

export type ArrowMode = "none" | "end" | "both"

export type CardShadow = "none" | "sm" | "md" | "lg" | "xl"

export type TextAlign = "left" | "center" | "right"

export type Card = {
  id: number
  project: number
  card_type: CardType
  text: string
  image?: string | null
  image_url?: string | null
  sticker_name?: string
  background_color?: string
  text_color?: string
  border_color?: string
  border_width?: number
  border_radius?: number
  shape?: CardShape
  shadow?: CardShadow
  text_align?: TextAlign
  font_family?: FontFamily
  font_size?: number
  font_bold?: boolean
  font_italic?: boolean
  font_underline?: boolean
  opacity?: number
  x: number
  y: number
  width: number
  height: number
  index: number
  unresolved_comments_count?: number
  reactions?: CardReactionSummary[]
}

export type CardReactionSummary = {
  emoji: string
  count: number
  reacted_by_me: boolean
}

export type CardCommentItem = {
  id: number
  card: number
  author: number
  author_info: SoftUser
  content: string
  resolved: boolean
  created_at: string
}

export type ProjectSnapshotItem = {
  id: number
  label: string
  is_auto: boolean
  created_by_info: SoftUser | null
  created_at: string
  cards_count: number
  wires_count: number
  preview_cards: PreviewCard[]
  preview_wires: PreviewWire[]
}

export type ProjectRestoredPayload = {
  project: Projet
  cards: Card[]
  wires: Wire[]
  snapshot_id?: number
  backup_snapshot_id?: number
}

export type PreviewCard = {
  id: number
  card_type: CardType
  text?: string
  sticker_name?: string
  background_color?: string
  border_color?: string
  border_radius?: number
  shape?: CardShape
  text_color?: string
  x: number
  y: number
  width: number
  height: number
  index: number
}

export type PreviewWire = {
  id: number
  fromId: number
  fromSide: Side
  toId: number
  toSide: Side
  color?: string
  style?: WireStyle | ""
  arrow_mode?: ArrowMode
}

export type CollaboratorRole = "viewer" | "editor"

export type ProjectRole = "owner" | CollaboratorRole

export type ProjectCollaborator = SoftUser & {
  role: CollaboratorRole
}

export type CollaboratorRoleInput = {
  user_id: number
  role: CollaboratorRole
}

export type PaginatedResponse<T> = {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}

export type Projet = {
  id: number
  owner?: number
  owner_info?: SoftUser | null
  collaborators?: SoftUser[]
  title: string
  description: string | null
  public: boolean
  theme?: string
  background_color?: string
  background_pattern?: BackgroundPattern
  wire_color?: string
  wire_style?: WireStyle
  share_token?: string
  collab_token?: string
  share_enabled?: boolean
  collab_enabled?: boolean
  my_role?: ProjectRole
  updated_at?: string
  cards_count?: number
  wires_count?: number
  preview_cards?: PreviewCard[]
  preview_wires?: PreviewWire[]
}

export type Side = "n" | "s" | "e" | "w"

export type Direction = Side | "nw" | "ne" | "sw" | "se"

export type Wire = {
  id: number
  project: number
  fromId: number
  toId: number
  fromSide: Side
  toSide: Side
  color?: string
  style?: WireStyle | ""
  stroke_width?: number
  label?: string
  arrow_mode?: ArrowMode
}

export type UserProfile = {
  id: number
  username: string
  email: string
}

export type SoftUser = {
  id: number
  username: string
  role?: CollaboratorRole
}

export type FriendshipItem = {
  id: number
  from_user: SoftUser
  to_user: SoftUser
  status: "pending" | "accepted"
  created_at: string
}

export type FriendsPayload = {
  friends: FriendshipItem[]
  incoming: FriendshipItem[]
  outgoing: FriendshipItem[]
}

export type Mode = "select" | "connect"
