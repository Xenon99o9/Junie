import type { Mode } from "./types"

type Props = {
  addCard: () => void
  mode: Mode
  setMode: (mode: Mode) => void
  setSelected: (id: number | null) => void
  onRetourMenu: () => void
}

const THEMES = [
  { label: "Default", value: "default" },
  { label: "Retro", value: "retro" },
  { label: "Cyberpunk", value: "cyberpunk" },
  { label: "Valentine", value: "valentine" },
  { label: "Aqua", value: "aqua" },
] as const

const ToolBar = ({ addCard, mode, setMode, setSelected, onRetourMenu }: Props) => {
  const changeMode = () => {
    if (mode === "connect") {
      setMode("select")
    } else {
      setMode("connect")
      setSelected(null)
    }
  }

  return (
    <div className="flex-col absolute top-0 left-0 w-60 h-screen z-20 overflow-hidden bg-primary p-4">
      <button className="btn btn-outline btn-secondary rounded-lg" onClick={onRetourMenu}>
        Retour au menu
      </button>
      <button className="btn btn-secondary rounded-lg" onClick={addCard}>
        Add Card
      </button>

      <button
        className={`btn rounded-lg ${
          mode === "connect" ? "btn-accent" : "btn-outline btn-secondary"
        }`}
        onClick={changeMode}
      >
        {mode === "connect" ? "Mode : Lier (actif)" : "Relier des cartes"}
      </button>

      <div className="dropdown mb-72">
        <div tabIndex={0} role="button" className="btn m-1 rounded-lg">
          Theme
          <svg
            width="12px"
            height="12px"
            className="inline-block h-2 w-2 fill-current opacity-60"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 2048 2048"
          >
            <path d="M1799 349l242 241-1017 1017L7 590l242-241 775 775 775-775z" />
          </svg>
        </div>
        <ul
          tabIndex={-1}
          className="rounded-lg dropdown-content bg-base-300 rounded-box z-1 w-52 p-2 shadow-2xl"
        >
          {THEMES.map(({ label, value }) => (
            <li key={value}>
              <input
                type="radio"
                name="theme-dropdown"
                className="theme-controller w-full btn btn-sm btn-block btn-ghost justify-start"
                aria-label={label}
                value={value}
              />
            </li>
          ))}
        </ul>
      </div>

      <div>To zoom or unZoom hold "Ctrl"</div>
    </div>
  )
}

export default ToolBar
