"use client";

import { useReveal } from './useReveal';

// Drop-in for server-rendered pages: runs the shared [data-reveal] / [data-stagger] observer.
export function Reveal() {
  useReveal();
  return null;
}
