export type CardType = "text" | "image" | "image_text" | "sticker"

export type FontFamily = "sans" | "serif" | "mono" | "cursive" | "display"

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
  font_family?: FontFamily
  font_size?: number
  font_bold?: boolean
  font_italic?: boolean
  opacity?: number
  x: number
  y: number
  width: number
  height: number
  index: number
}

export type Projet = {
  id: number
  owner?: number
  title: string
  description: string | null
  public: boolean
  theme?: string
  background_color?: string
  wire_color?: string
  share_token?: string
  collab_token?: string
  updated_at?: string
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
}

export type UserProfile = {
  id: number
  username: string
  email: string
}

export type SoftUser = {
  id: number
  username: string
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
