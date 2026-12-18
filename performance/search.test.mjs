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
