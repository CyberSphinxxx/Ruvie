import { afterEach, expect, it, vi } from 'vitest';
import script from '../../../src-tauri/src/vidfast-controls.js?raw';

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); document.body.replaceChildren(); });

function movie(url = 'https://player.vidfast.vc/movie/771?server=Bravo', nested = false) {
  const iframe = document.createElement('iframe');
  document.body.append(iframe);
  const frame = iframe.contentWindow!;
  const doc = frame.document;
  doc.body.innerHTML = `
    <div class="vf-player">
      <video></video>
      <div class="vf-controls">
        <button class="vf-play-button"><svg><path /></svg></button>
        <button class="vf-subtitles-button"><svg></svg></button>
        <button class="vf-settings-button"><svg></svg><span class="quality">Quality</span></button>
        <button class="sound"><input type="range"></button>
        <button class="vf-button pip"><svg></svg></button>
        <button class="fullscreen"><svg></svg></button>
      </div>
    </div>`;
  const run = new Function('window', 'document', 'location', 'Element', script);
  const realm = frame as Window & typeof globalThis;
  run(nested ? { top: window, parent: frame } : frame, doc, new URL(url), realm.Element);
  const get = (selector: string) => doc.querySelector<HTMLElement>(selector)!;
  const click = (selector: string, init: MouseEventInit = {}) => {
    get(selector).dispatchEvent(new realm.MouseEvent('click', {
      bubbles: true, cancelable: true, detail: 1, ...init,
    }));
  };
  return { doc, get, click };
}

it('activates playback and settings once when pointer clicks are intercepted', () => {
  const { doc, get, click } = movie();
  doc.addEventListener('click', event => {
    if (event.detail > 0) event.stopImmediatePropagation();
  }, true);
  const video = get('video') as HTMLVideoElement;
  video.pause = vi.fn();
  video.play = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(video, 'paused', { configurable: true, value: false });
  click('.vf-play-button svg');
  expect(video.pause).toHaveBeenCalledOnce();
  Object.defineProperty(video, 'paused', { value: true });
  click('.vf-play-button');
  expect(video.play).toHaveBeenCalledOnce();
  for (const selector of ['.vf-settings-button', '.pip']) {
    const action = vi.fn();
    get(selector).onclick = action;
    click(selector + ' svg');
    expect(action).toHaveBeenCalledTimes(1);
    get(selector).click();
    expect(action).toHaveBeenCalledTimes(2);
  }
  const choose = vi.fn();
  get('.quality').onclick = choose;
  click('.quality', { clientY: 40 });
  expect(choose).toHaveBeenCalledOnce();
});

it.each(['movie/771', 'tv/1434/1/1'])('toggles fullscreen on the whole player for %s', path => {
  const { doc, get, click } = movie('https://player.vidfast.vc/' + path);
  const player = get('.vf-player');
  const message = vi.spyOn(doc.defaultView!.parent, 'postMessage').mockImplementation(() => {});
  Object.defineProperty(doc, 'fullscreenEnabled', { value: false });
  const pip = vi.fn();
  get('.pip').onclick = pip;
  click('.pip');
  expect(pip).toHaveBeenCalledOnce();
  expect(message).not.toHaveBeenCalled();
  click('.fullscreen svg');
  expect(message).toHaveBeenCalledExactlyOnceWith('ruvie:toggle-fullscreen', '*');
  const button = get('.fullscreen');
  button.className = 'vf-button vf-fullscreen-button';
  button.after(doc.createElement('div'));
  button.click();
  expect(message).toHaveBeenCalledTimes(2);
  button.className = 'vf-button';
  button.setAttribute('aria-label', 'Exit fullscreen');
  button.after(doc.createElement('button'));
  button.click();
  expect(message).toHaveBeenCalledTimes(3);
  player.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true }));
  expect(message).toHaveBeenCalledTimes(4);
  player.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect(message).toHaveBeenLastCalledWith('ruvie:exit-fullscreen', '*');
});

it('offers the finder only after opening an explicitly empty VidFast captions menu', () => {
  vi.useFakeTimers();
  const { doc, get, click } = movie();
  const message = vi.spyOn(doc.defaultView!.parent, 'postMessage').mockImplementation(() => {});
  const captions = get('.vf-subtitles-button');
  const player = get('.vf-player');
  captions.onclick = vi.fn();
  player.innerText = 'Subtitles\nOff\nEnglish';
  click('.vf-subtitles-button svg');
  vi.advanceTimersByTime(1200);
  expect(captions.onclick).toHaveBeenCalledOnce();
  expect(message).not.toHaveBeenCalled();
  player.innerText = 'Subtitles\nNo subtitles available';
  click('.vf-settings-button');
  vi.advanceTimersByTime(1200);
  expect(message).not.toHaveBeenCalled();
  player.innerText = 'Subtitles\nLoading';
  click('.vf-subtitles-button');
  vi.advanceTimersByTime(200);
  player.innerText = 'Subtitles\nNo subtitles';
  vi.advanceTimersByTime(1200);
  expect(message).toHaveBeenCalledExactlyOnceWith('ruvie:missing-subtitles', '*');
});

it('leaves the volume slider, picture, modified clicks and other frames alone', () => {
  const { get, click } = movie();
  for (const selector of ['input', 'video', '.vf-play-button']) {
    const received = vi.fn();
    get(selector).addEventListener('click', received);
    click(selector, { ctrlKey: selector === '.vf-play-button' });
    expect(received).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ detail: 1 }));
  }
  for (const other of [movie('https://example.org/movie/771'), movie('https://player.vidfast.vc/'), movie(undefined, true)]) {
    const received = vi.fn();
    other.get('button').onclick = received;
    other.click('button');
    expect(received).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ detail: 1 }));
  }
});
