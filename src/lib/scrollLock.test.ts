import { expect, it } from 'vitest';
import { lockDocumentScroll } from './scrollLock';
import { plainSynopsis } from './text';
it('holds a shared lock through either nested close order', () => {
  document.body.style.overflow='auto';const parent=lockDocumentScroll(), child=lockDocumentScroll();parent();expect(document.body.style.overflow).toBe('hidden');child();expect(document.body.style.overflow).toBe('auto');parent();expect(document.body.style.overflow).toBe('auto');
});
it('retains paragraph meaning without provider whitespace or executable markup', () => {
  expect(plainSynopsis('<p>One &amp; two.</p><br><br><p>Three. &#65;</p><script>bad()</script>')).toBe('One & two.\n\nThree. A');
});
