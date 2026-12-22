import test from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml, richHtml, branded } from '../src/lib/mailFormat';
test('mail formatting escapes user-supplied HTML and preserves limited rich text',()=>{
 const v=richHtml('<script>alert(1)</script>\n**Important** _message_');
 assert.ok(!v.includes('<script>')); assert.match(v,/&lt;script&gt;/); assert.match(v,/<strong>Important<\/strong>/); assert.match(v,/<em>message<\/em>/); assert.match(v,/<br>/);
 assert.equal(escapeHtml('"&<>\''),'&quot;&amp;&lt;&gt;&#39;'); assert.match(branded(v),/Barid-IN/);
});
