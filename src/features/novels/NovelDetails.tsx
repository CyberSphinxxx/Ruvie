import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { BookOpen } from "lucide-react";
import { DetailStage } from "../../components/DetailStage";
import { bookSnapshot } from "../../lib/catalogCache";
import { getPlatform, type NovelBook } from "../../platform";
import { OnlineContentPanel } from "../content/OnlineContentPanel";
import { ReadingSections, useChapterLink } from "../details/ReadingSections";

export function NovelDetails({ book, readingPath, stageTarget, back }: {
  book: NovelBook; readingPath: string; stageTarget?: HTMLElement; back?: ReactNode;
}) {
  const reading = useChapterLink("novel-chapters");
  const cached = bookSnapshot(getPlatform(), book.id);
  return <section className={stageTarget ? "title-details-page inline-details" : "title-details-page media-browse-layout"}>
    <DetailStage id={book.id} description={book.description ?? cached?.description ?? null} title={book.title}
      image={book.backdropUrl ?? cached?.backdropUrl ?? null} poster={book.coverUrl}
      genres={book.genres} stageTarget={stageTarget} back={back}
      meta={<><span>Light novel</span>{book.releaseYear && <span>{book.releaseYear}</span>}{book.author && <span>{book.author}</span>}</>}>
      {book.chapterCount > 0 ? <Link className="btn btn-primary" to={readingPath}><BookOpen size={16} />Read book</Link>
        : <a className="btn btn-primary" {...reading.link}><BookOpen size={16} />View chapters</a>}
    </DetailStage>
    <div className="spotlight-details-content">
      <ReadingSections reading={reading}>
        <OnlineContentPanel key={book.id} book={book} />
      </ReadingSections>
    </div>
  </section>;
}
