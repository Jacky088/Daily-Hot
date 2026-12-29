// 猫眼榜单页面内联对象字面量解析单测：
// 页面会写出 `"utm_term":undefined` 这类 JS 字面量（非严格 JSON），直接 JSON.parse 会抛错，
// 导致「全球电影票房总榜」接口 500。parseLooseJson 仅替换字符串外的非法字面量。

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { parseLooseJson } from '../src/modules/maoyan/maoyan.module.ts'

describe('parseLooseJson', () => {
  it('严格 JSON 原样解析', () => {
    const obj = parseLooseJson('{"data":{"detail":{"list":[1,2],"tips":"ok"}}}')
    assert.deepEqual(obj.data.detail.list, [1, 2])
    assert.equal(obj.data.detail.tips, 'ok')
  })

  it('字符串外的 undefined / NaN / Infinity 值替换为 null', () => {
    const obj = parseLooseJson(
      '{"data":{"ua":{},"utm_term":undefined,"n":NaN,"i":Infinity,"ni":-Infinity,"arr":[undefined,1],"detail":{"list":[{"box":"1"}],"tips":"t"}}}',
    )
    assert.equal(obj.data.utm_term, null)
    assert.equal(obj.data.n, null)
    assert.equal(obj.data.i, null)
    assert.equal(obj.data.ni, null)
    assert.deepEqual(obj.data.arr, [null, 1])
    assert.equal(obj.data.detail.list[0].box, '1')
  })

  it('字符串内的 undefined 字样不被改写', () => {
    const obj = parseLooseJson('{"a":"undefined","b":"x: undefined, y","c":undefined}')
    assert.equal(obj.a, 'undefined')
    assert.equal(obj.b, 'x: undefined, y')
    assert.equal(obj.c, null)
  })
})
