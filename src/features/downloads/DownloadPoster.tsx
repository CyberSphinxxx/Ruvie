import { BookOpen, Film } from "lucide-react";
import { Artwork } from "../../components/Artwork";

export function DownloadPoster({ src, title, reading }: {
  src?: string | null;
  title: string;
  reading: boolean;
}) {
  return <Artwork className="download-poster" src={src || null} title={title}
    fallbackIcon={reading ? <BookOpen size={20} /> : <Film size={20} />} />;
}
