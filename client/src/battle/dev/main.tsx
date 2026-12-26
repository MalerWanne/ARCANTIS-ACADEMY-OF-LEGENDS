// Einstieg der Entwickler-Übersicht aller Karten (client/cards.html, nur Dev-Server; nicht im Produktions-Build).
import { createRoot } from 'react-dom/client';
import '../../styles/base.css';
import '../../ui/ui.css';
import '../ui/battle.css';
import './cardGallery.css';
import { CardGallery } from './CardGallery';

createRoot(document.getElementById('root')!).render(<CardGallery />);
