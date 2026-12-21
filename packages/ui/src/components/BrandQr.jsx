// SPDX-License-Identifier: Apache-2.0
// QR da marca do Cialai, o mesmo no pareamento do celular e no Broto. O
// desenho, o mapa do mascote e a biblioteca `qrcode` só carregam quando um QR
// aparece, para ficarem fora da primeira pintura. O lado na tela vem da folha
// de estilo; `size` é esse lado em px de CSS, que decide a correção e o
// tamanho do mascote. O texto só existe no desenho, nunca no DOM.
import React, { useEffect, useRef } from 'react';

export const loadBrandQr = () => import('./brand-qr.js');

export default function BrandQr({ text, size, label, onError, onDrawn }) {
  const canvas = useRef(null);
  useEffect(() => {
    if (!text || !canvas.current) return undefined;
    let active = true;
    loadBrandQr()
      .then(({ renderBrandQr }) => {
        if (!active || !canvas.current) return;
        const model = renderBrandQr(canvas.current, text, { cssSize: size, dpr: window.devicePixelRatio || 1 });
        onDrawn?.(model);
      })
      .catch((error) => { if (active) onError?.(error); });
    return () => { active = false; };
  }, [text, size]);
  return <canvas ref={canvas} role="img" aria-label={label} />;
}
