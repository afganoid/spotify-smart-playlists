import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CoverPicker } from './CoverPicker';

const render = (title: string, suggestion: string) =>
  renderToStaticMarkup(
    <CoverPicker saved={{ mode: 'photo', image: 'data:image/jpeg;base64,x' }} title={title} era="" failed={false}
      suggestion={suggestion} artistImage={undefined} onChange={() => {}} />,
  );

describe('CoverPicker photo search', () => {
  it('offers Google Images for the current search in a new tab, and says how to paste', () => {
    const html = render('Mis temas', 'Soda Stereo');
    expect(html).toContain('href="https://www.google.com/search?tbm=isch&amp;q=Soda+Stereo" target="_blank" rel="noopener noreferrer">Buscar en Google Imágenes</a>');
    expect(html).toContain('Ctrl+V');
  });

  it('uses the playlist name when there is nothing else, and no link without either', () => {
    expect(render('Mis temas', '')).toContain('q=Mis+temas');
    expect(render('', '')).not.toContain('google.com');
  });
});

describe('CoverPicker uploaded image', () => {
  const upload = (original?: string) =>
    renderToStaticMarkup(
      <CoverPicker saved={{ mode: 'upload', image: 'data:image/jpeg;base64,shown', original }} title="Mis temas" era="80s" tracks={[]}
        failed={false} suggestion="" artistImage={undefined} onChange={() => {}} />,
    );

  it('shows a saved cover as it was saved, with the text toggle matching it', () => {
    const withText = upload('data:image/jpeg;base64,clean');
    expect(withText).toContain('<input type="checkbox" checked=""/>Mostrar texto sobre la imagen');
    expect(withText).toContain('src="data:image/jpeg;base64,shown"');

    const without = upload();
    expect(without).toContain('<input type="checkbox"/>Mostrar texto sobre la imagen');
    expect(without).toContain('src="data:image/jpeg;base64,shown"');
  });
});
