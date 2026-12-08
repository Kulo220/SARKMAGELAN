// Composants Preact écrits avec des gabarits htm (pas d'étape de compilation)
import { h, render, Fragment } from 'preact';
import htm from 'htm';

export const html = htm.bind(h);
export { h, render, Fragment };
