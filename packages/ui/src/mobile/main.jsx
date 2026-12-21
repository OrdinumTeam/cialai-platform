// SPDX-License-Identifier: Apache-2.0
import React from 'react';
import { createRoot } from 'react-dom/client';
import '../styles.css';
import '../desktop/macos.css';
import './mobile.css';
import '../desktop/brand.css';
import { remoteBridgeUrl } from '@cialai/protocol/native';
import * as remote from '../lib/remote.js';
import { installMobileLinks } from './links.js';
import MobileApp from './MobileApp.jsx';
import { localeReady } from './i18n.js';

const params = new URLSearchParams(location.search);
// A camada visual da casca em shell.css ativa por este atributo; mobile.html
// ja o traz, e a garantia aqui cobre qualquer pagina servida sem ele.
if (!document.documentElement.dataset.platform) document.documentElement.dataset.platform = 'macos';
if (params.get('motion') === '0' || matchMedia('(prefers-reduced-motion: reduce)').matches) document.documentElement.dataset.motion = 'none';
const bridge = remoteBridgeUrl(location, params.get('bridge') || '');
if (bridge) remote.configure({ url: bridge });
installMobileLinks();
// O catálogo do idioma em uso chega antes da primeira pintura; sem ele em 1,5 s,
// a tela abre em português e troca quando ele chegar.
Promise.race([localeReady, new Promise((resolve) => { setTimeout(resolve, 1500); })])
  .then(() => createRoot(document.getElementById('root')).render(<MobileApp />));
