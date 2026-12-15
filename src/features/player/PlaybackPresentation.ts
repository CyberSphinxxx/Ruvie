import { createContext, useContext } from "react";
export const PlaybackPresentation = createContext<'full' | 'mini'>('full');
export const usePlaybackPresentation = () => useContext(PlaybackPresentation);
