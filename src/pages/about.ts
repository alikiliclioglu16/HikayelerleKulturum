import { header, footer } from '../ui/shell';
import './about/hakkimizda.css';
// the page as designed (static, written by us): the site's own header and footer go round it
import content from './about/hakkimizda.html?raw';

/** "Hakkımızda": the project, its values, the families it is for, and the team. */
export function renderAbout(app: HTMLElement) {
  document.title = 'Hakkımızda | Hikâyelerle Kültürüm';
  const holder = document.createElement('div');
  holder.innerHTML = content;
  const main = holder.firstElementChild as HTMLElement;
  // the page is on warm paper from top to bottom, the header and footer too
  document.body.classList.add('about-page');
  app.replaceChildren(header('about'), main, footer());
  return () => document.body.classList.remove('about-page');
}
