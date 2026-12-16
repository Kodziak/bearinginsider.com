import { expect, test } from 'bun:test';
import { settleHtml } from './settle-html';

const RC = '$RB=[];$RV=function(a){};$RC=function(a,b){};';
const page = (shell: string, rest: string) => `<html><body>${shell}${rest}</body></html>`;

test('a page without pending blocks stays as it is', () => {
  const html = page('<!--$--><p>a</p><!--/$-->', '');
  expect(settleHtml(html)).toBe(html);
});

test('a block takes the place of its skeleton, and the moving scripts go', () => {
  const html = page(
    '<main><!--$?--><template id="B:0"></template><i>wait</i><!--/$--></main>',
    `<script>self.__next_f.push([1,"$RC(\\"x\\")"])</script><div hidden id="S:0"><div>a<div>b</div></div></div><script>${RC}$RC("B:0","S:0")</script>`,
  );
  expect(settleHtml(html)).toBe(
    page(
      '<main><!--$--><div>a<div>b</div></div><!--/$--></main>',
      '<script>self.__next_f.push([1,"$RC(\\"x\\")"])</script>',
    ),
  );
});

test('blocks inside blocks, table rows, and a skeleton that itself arrived in parts', () => {
  const html = page(
    '<!--$?--><template id="B:0"></template><!--$--><i></i><!--/$--><template id="P:3"></template><!--/$-->',
    '<div hidden id="S:0"><table><tbody><template id="P:1"></template></tbody></table><!--$?--><template id="B:1"></template><!--/$--></div>' +
      '<table hidden><tbody id="S:1"><tr><td>1</td></tr></tbody></table><script>$RS=function(a,b){};$RS("S:1","P:1")</script>' +
      '<div hidden id="S:3">wait</div><script>$RS("S:3","P:3")</script>' +
      `<script>${RC}$RC("B:0","S:0")</script><div hidden id="S:2">two</div><script>$RC("B:1","S:2")</script>`,
  );
  expect(settleHtml(html)).toBe(
    page(
      '<!--$--><table><tbody><tr><td>1</td></tr></tbody></table><!--$-->two<!--/$--><!--/$-->',
      '',
    ),
  );
});

test('a page with anything it does not know is left alone', () => {
  const shell = '<!--$?--><template id="B:0"></template><!--/$-->';
  // waits for a stylesheet
  expect(
    settleHtml(page(shell, '<div hidden id="S:0">a</div><script>$RR("B:0","S:0",[])</script>')),
  ).toBeNull();
  // the block never came
  expect(settleHtml(page(shell, ''))).toBeNull();
  // hidden in an element of another kind
  expect(
    settleHtml(page(shell, '<math hidden id="S:0">a</math><script>$RC("B:0","S:0")</script>')),
  ).toBeNull();
  // a block nothing asks for
  expect(
    settleHtml(
      page(
        shell,
        '<div hidden id="S:0">a</div><div hidden id="S:1">b</div><script>$RC("B:0","S:0")</script>',
      ),
    ),
  ).toBeNull();
});

test('texts that meet stay two nodes', () => {
  const html = page(
    '<p>one<template id="P:1"></template>three</p><!--$?--><template id="B:0"></template><!--/$-->',
    '<div hidden id="S:1">two</div><script>$RS("S:1","P:1")</script><div hidden id="S:0">a</div><script>$RC("B:0","S:0")</script>',
  );
  expect(settleHtml(html)).toBe(page('<p>one<!-- -->two<!-- -->three</p><!--$-->a<!--/$-->', ''));
});
