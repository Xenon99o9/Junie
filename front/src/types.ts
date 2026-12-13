export type CardType = "text" | "image" | "image_text"

export type Card = {
  id: number
  project: number
  card_type: CardType
  text: string
  image?: string | null
  image_url?: string | null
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
}

export type UserProfile = {
  id: number
  username: string
  email: string
}

export type Mode = "select" | "connect"
