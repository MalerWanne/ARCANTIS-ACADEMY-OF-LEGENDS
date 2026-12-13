import { createRoot } from 'react-dom/client';
import '../styles/base.css';
import '../ui/ui.css';
import './design.css';
import { DesignPage } from './DesignPage';

createRoot(document.getElementById('root')!).render(<DesignPage />);
