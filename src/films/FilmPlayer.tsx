import { FilmPlayer as KitFilmPlayer } from "jim-learn/kit/films"
import type { FilmDef } from "./kit"

/** The kit's film player, imported by each film as "../../FilmPlayer". A film whose voice isn't recorded yet (timing.json `draft`) says so. */
export function FilmPlayer({ film }: { film: FilmDef }) {
  const draft = (film.timing as { draft?: boolean }).draft === true
  return (
    <>
      <KitFilmPlayer film={film} />
      {draft && <p className="mt-2 text-caption text-muted-foreground">这段还没有配音，看字幕就行。</p>}
    </>
  )
}
