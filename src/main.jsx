import React from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/bebas-neue/400.css';
import '@fontsource/montserrat/300.css';
import '@fontsource/montserrat/400.css';
import App from './App.jsx';
import './style.css';

createRoot(document.getElementById('root')).render(<App />);
