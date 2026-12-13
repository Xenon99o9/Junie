import type { CardType, Mode } from "./types"
import { PROJECT_THEMES } from "./stickers"

type Props = {
  addCard: (cardType?: CardType) => void
  mode: Mode
  setMode: (mode: Mode) => void
  setSelected: (id: number | null) => void
  onRetourMenu: () => void
  theme: string
  onChangeTheme: (theme: string) => void
  stylePanelOpen: boolean
  onToggleStylePanel: () => void
}

const ToolBar = ({
  addCard,
  mode,
  setMode,
  setSelected,
  onRetourMenu,
  theme,
  onChangeTheme,
  stylePanelOpen,
  onToggleStylePanel,
}: Props) => {
  const changeMode = () => {
    if (mode === "connect") {
      setMode("select")
    } else {
      setMode("connect")
      setSelected(null)
    }
  }

  return (
    <div className="flex flex-col gap-2 absolute top-0 left-0 w-60 h-screen z-20 overflow-y-auto bg-primary p-4">
      <button className="btn btn-outline btn-secondary rounded-lg" onClick={onRetourMenu}>
        Retour au menu
      </button>
      <div className="flex flex-col gap-1.5">
        <button className="btn btn-secondary btn-sm rounded-lg" onClick={() => addCard("text")}>
          + Card Texte
        </button>
        <button className="btn btn-secondary btn-sm rounded-lg" onClick={() => addCard("image")}>
          + Card Image
        </button>
        <button className="btn btn-secondary btn-sm rounded-lg" onClick={() => addCard("image_text")}>
          + Card Image & Texte
        </button>
      </div>

      <button
        className={`btn rounded-lg ${
          mode === "connect" ? "btn-accent" : "btn-outline btn-secondary"
        }`}
        onClick={changeMode}
      >
        {mode === "connect" ? "Mode : Lier (actif)" : "Relier des cartes"}
      </button>

      <button
        className={`btn btn-sm rounded-lg ${
          stylePanelOpen ? "btn-accent" : "btn-outline btn-secondary"
        }`}
        onClick={onToggleStylePanel}
      >
        Personnalisation & Stickers
      </button>

      <div className="dropdown">
        <div tabIndex={0} role="button" className="btn btn-sm w-full justify-between rounded-lg">
          <span>Thème : {theme}</span>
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
          className="rounded-lg dropdown-content bg-base-300 rounded-box z-10 w-52 p-2 shadow-2xl mt-1"
        >
          {PROJECT_THEMES.map(({ label, value }) => (
            <li key={value}>
              <button
                type="button"
                onClick={() => onChangeTheme(value)}
                className={`w-full btn btn-sm btn-block justify-start ${
                  theme === value ? "btn-primary" : "btn-ghost"
                }`}
              >
                {label}
              </button>
            </li>
          ))}
        </ul>
      </div>

      <div>To zoom or unZoom hold "Ctrl"</div>
    </div>
  )
}

export default ToolBar
