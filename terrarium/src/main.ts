import './ui/style.css';
import { Game } from './app';
const dev = import.meta.env.DEV && new URLSearchParams(location.search).has('q');
if (dev) void import('./dev'); else { const g = new Game(); (window as unknown as { game: Game }).game = g; void g.start(); }
