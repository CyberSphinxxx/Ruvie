export type SourceKind = "anime" | "manga" | "novel";
export interface SourceSearchResult {
  id: string;
  title: string;
  image?: string;
  url?: string;
}
export interface LocalSourceAdapter<TDetails, TContent> {
  readonly id: string;
  readonly kind: SourceKind;
  readonly name: string;
  search(query: string, page?: number, background?: () => boolean): Promise<SourceSearchResult[]>;
  getDetails(id: string, refresh?: boolean): Promise<TDetails>;
  getContent(id: string): Promise<TContent>;
}
export interface MangaChapter {
  id: string;
  title: string;
  url: string;
  uploadDate: string;
}
export interface MangaPage {
  pageNumber: number;
  imageUrl: string;
}
export interface LNChapter {
  id: string;
  number: number;
  title: string;
  url: string;
}
export interface LNChapterContent {
  id: string;
  novelId: string;
  title: string;
  chapterNumber: number;
  content: string;
  prevChapterId?: string | null;
  nextChapterId?: string | null;
}
export interface SubtitleTrack {
  url: string;
  lang: string;
  default?: boolean;
}
export interface StreamLink {
  quality: string;
  audio: string;
  provider?: string;
  server?: string;
  url: string;
  directUrl?: string;
  referer?: string;
  duration?: number;
  isHls: boolean;
  isEmbed?: boolean;
  subtitles?: SubtitleTrack[];
}
