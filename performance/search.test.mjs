import test from 'node:test';
import assert from 'node:assert/strict';
import { searchText, MAX_MATCHES, MAX_QUERY_LENGTH } from './search.mjs';

test('finds all literal case-insensitive non-overlapping occurrences in source order', () => {
  assert.deepEqual(searchText('locaL a\nlocal b', 'LOCAL'), {
    matches: [{offset:0,length:5,line:1,column:1},{offset:8,length:5,line:2,column:1}],
    truncated: false
  });
  assert.deepEqual(searchText('aaaaa', 'aa').matches.map(x => x.offset), [0,2]);
});

test('regex punctuation, slashes and whitespace are all literal', () => {
  for (const token of ['.', '*', '+', '?', '^', '$', '{', '}', '(', ')', '|', '[', ']', '\\', '/', '  ', 'a.*b', '(a+)+']) {
    assert.deepEqual(searchText('x'+token+'y', token), {
      matches:[{offset:1,length:token.length,line:1,column:2}], truncated:false
    }, token);
  }
});

test('empty input and absence produce no matches', () => {
  for (const [text, query] of [['','x'],['abc',''],['abc','z']]) {
    assert.deepEqual(searchText(text, query), {matches:[],truncated:false});
  }
});

test('caps without a false more-results flag at the exact boundary', () => {
  assert.equal(searchText('aa', 'a', {limit:2}).truncated, false);
  assert.equal(searchText('aaa', 'a', {limit:2}).truncated, true);
  assert.equal(searchText('aaa', 'a', {limit:2}).matches.length, 2);
  assert.deepEqual(searchText('yes', 's', {limit:0}), {matches:[],truncated:true});
  assert.deepEqual(searchText('yes', 'x', {limit:0}), {matches:[],truncated:false});
  assert.equal(searchText('z'.repeat(50_000), 'z').matches.length, 100);
});

test('positions work across mixed line endings and multiline queries', () => {
  assert.deepEqual(searchText('Qr\r\nQ\rQ\nQ','q').matches.map(m=>[m.line,m.column]),
    [[1,1],[2,1],[3,1],[4,1]]);
  assert.deepEqual(searchText('x\r\ny', '\n').matches[0], {offset:2,length:1,line:1,column:3});
  assert.deepEqual(searchText('p\nx\r\nY', 'x\r\ny').matches[0], {offset:2,length:4,line:2,column:1});
});

test('Unicode simple case fold preserves offsets into the original UTF-16 text', () => {
  assert.deepEqual(searchText('İ😀 K Σ ς', 'k').matches[0], {offset:4,length:1,line:1,column:5});
  assert.deepEqual(searchText('İ😀 K Σ ς','σ').matches.map(v=>v.offset), [6,8]);
  assert.deepEqual(searchText('x😀y','😀').matches[0], {offset:1,length:2,line:1,column:2});
});

test('rejects invalid bounds and input', () => {
  for (const limit of [-1, 1.5, NaN, MAX_MATCHES+1]) {
    assert.throws(()=>searchText('aa','a',{limit}), RangeError);
  }
  assert.throws(()=>searchText('a','z'.repeat(MAX_QUERY_LENGTH+1)),RangeError);
  assert.throws(()=>searchText(undefined,'x'),TypeError);
  assert.throws(()=>searchText('a',null),TypeError);
});

test('pre-cancelled work never returns results', () => {
  assert.throws(()=>searchText('abc','a',{signal:AbortSignal.abort()}),{name:'AbortError'});
});

test('reuse the immutable-document searcher across distant, backward and multiline matches', async () => {
  const { createTextSearcher } = await import('./search.mjs');
  const row = 'local x="K"\r\nlocal y=true\rreturn y\n';
  const text = row.repeat(1300) + 'OneRareKey' + row.repeat(600) + 'AnotherRareKey';
  const search = createTextSearcher(text);
  for (const query of ['AnotherRareKey','OneRareKey','key','y\r','K','\n','x','missing','OneRareKey']) {
    assert.deepEqual(search(query,{limit:70}), searchText(text,query,{limit:70}));
    for (const hit of search(query,{limit:70}).matches) {
      const prefix = text.slice(0,hit.offset);
      // The LF in CRLF still belongs to the preceding line in this API.
      const complete = prefix.match(/\n|\r(?!\n)/g)?.length ?? 0;
      const insideCRLF = prefix.endsWith('\r') && text[hit.offset] === '\n';
      assert.equal(hit.line,1 + complete - Number(insideCRLF));
    }
  }
});

test('quick-open finds literal names only, preserving order and Unicode fold', async () => {
  const { findDocuments } = await import('./search.mjs');
  const docs = ['readme.luau','Key[1].luau','my-key[1].lua','Key1.luau'].map((name,i) =>
    ({id:String(i),name,get text(){throw new Error('name search read file contents');}}));
  assert.deepEqual(findDocuments(docs,'  KEY[1]  '),{documents:[docs[1],docs[2]],truncated:false});
  assert.deepEqual(findDocuments(docs,'LUAU',{limit:1}),{documents:[docs[0]],truncated:true});
  assert.deepEqual(findDocuments(docs,'key[1]',{limit:2}),{documents:[docs[1],docs[2]],truncated:false});
  assert.deepEqual(findDocuments(docs,'unknown',{limit:0}),{documents:[],truncated:false});
  assert.deepEqual(findDocuments(docs,'key[1]',{limit:0}),{documents:[],truncated:true});
  assert.deepEqual(findDocuments(docs,'  '),{documents:[],truncated:false});
});

test('CRLF crossing a cached block boundary retains the original UTF-16 column', async () => {
  const { createTextSearcher } = await import('./search.mjs');
  const text = 'a'.repeat(16_383) + '\r\n😀K\rfinal';
  const search = createTextSearcher(text);
  assert.deepEqual(search('final').matches[0], {offset:16_389,length:5,line:3,column:1});
  assert.deepEqual(search('\n').matches[0], {offset:16_384,length:1,line:1,column:16_385});
  assert.deepEqual(search('k').matches[0], {offset:16_387,length:1,line:2,column:3});
});
