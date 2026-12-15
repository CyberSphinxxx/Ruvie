import { createContext } from "react";

// Portals keep React ownership, but outside-pointer checks need DOM ownership too.
export const PopupOwner = createContext<string | undefined>(undefined);
