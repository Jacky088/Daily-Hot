import { gzipSync, unzipSync, deflateSync, inflateSync, brotliCompressSync, brotliDecompressSync } from 'node:zlib'
import crypto from 'node:crypto'
import { Buffer } from 'node:buffer'
import { Common, renderByEncoding } from '../common.ts'

import type { RouterMiddleware } from '@oak/oak'

class ServiceHash {
  handle(): RouterMiddleware<'/hash'> {
    return async (ctx) => {
      // v3 参数名为 text；旧参数 content 继续兼容（query 与 JSON body 均支持）
      const content =
        (await Common.getParam('content', ctx.request, true)) || (await Common.getParam('text', ctx.request, true))

      if (!content) {
        return Common.requireArguments('content', ctx.response)
      }

      // 长度上限：哈希卡面向短文本（口令/短串），过大输入纯属 CPU 滥用
      if (content.length > 10000) {
        ctx.response.status = 400
        ctx.response.body = Common.buildJson(null, 400, '内容长度不能超过 10000 个字符')
        return
      }

      const data = {
        source: content,
        md5: Common.md5(content, 'hex'),
        sha: {
          sha1: this.sha1(content),
          sha256: this.sha256(content),
          sha512: this.sha512(content),
        },
        base64: {
          encoded: this.base64Encode(content),
          decoded: this.base64Decode(content),
        },
        url: {
          encoded: this.urlEncode(content),
          decoded: this.urlDecode(content),
        },
        gzip: {
          encoded: this.gzipEncode(content),
          decoded: this.gzipDecode(content),
        },
        deflate: {
          encoded: this.deflateEncode(content),
          decoded: this.deflateDecode(content),
        },
        brotli: {
          encoded: this.brotliEncode(content),
          decoded: this.brotliDecode(content),
        },
      }

      renderByEncoding(ctx, {
        text: () =>
          [
            'Hash 等编码转换结果',
            '',
            `原始内容 => ${data.source}`,
            `MD5 => ${data.md5}`,
            `SHA1 => ${data.sha.sha1}`,
            `SHA256 => ${data.sha.sha256}`,
            `SHA512 => ${data.sha.sha512}`,
            `Base64 编码 => ${data.base64.encoded}`,
            `Base64 解码 => ${data.base64.decoded}`,
            `URL 编码 => ${data.url.encoded}`,
            `URL 解码 => ${data.url.decoded}`,
            `Gzip 编码 => ${data.gzip.encoded}`,
            `Gzip 解码 => ${data.gzip.decoded}`,
            `Deflate 编码 => ${data.deflate.encoded}`,
            `Deflate 解码 => ${data.deflate.decoded}`,
            `Brotli 编码 => ${data.brotli.encoded}`,
            `Brotli 解码 => ${data.brotli.decoded}`,
          ].join('\n'),
        markdown: () =>
          `# 🔐 Hash & 编码转换\n\n## 原始内容\n\n\`\`\`\n${data.source}\n\`\`\`\n\n## Hash 值\n\n**MD5**: \`${data.md5}\`\n\n**SHA1**: \`${data.sha.sha1}\`\n\n**SHA256**: \`${data.sha.sha256}\`\n\n**SHA512**: \`${data.sha.sha512}\`\n\n## 编码结果\n\n### Base64\n- **编码**: \`${data.base64.encoded}\`\n- **解码**: \`${data.base64.decoded}\`\n\n### URL\n- **编码**: \`${data.url.encoded}\`\n- **解码**: \`${data.url.decoded}\``,
        json: () => Common.buildJson(data),
      })
    }
  }

  sha1(content: string) {
    return crypto.createHash('sha1').update(content).digest('hex')
  }

  sha256(content: string) {
    return crypto.createHash('sha256').update(content).digest('hex')
  }

  sha512(content: string) {
    return crypto.createHash('sha512').update(content).digest('hex')
  }

  base64Encode(content: string) {
    return Buffer.from(content).toString('base64')
  }

  base64Decode(content: string) {
    try {
      return Buffer.from(content, 'base64').toString('utf8')
    } catch {
      return ''
    }
  }

  urlEncode(content: string) {
    return encodeURIComponent(content)
  }

  urlDecode(content: string) {
    try {
      return decodeURIComponent(content)
    } catch {
      return ''
    }
  }

  gzipEncode(content: string) {
    return gzipSync(Buffer.from(content)).toString('hex')
  }

  // 解压体积上限：最大 1MB，防范恶意高压缩比解压炸弹（Zip Bomb DoS）耗尽内存
  private static readonly MAX_DECOMPRESSED_BYTES = 1024 * 1024

  gzipDecode(content: string) {
    try {
      return unzipSync(Buffer.from(content.replace(/\s+/g, ''), 'hex'), {
        maxOutputLength: ServiceHash.MAX_DECOMPRESSED_BYTES,
      }).toString('utf8')
    } catch {
      return ''
    }
  }

  deflateEncode(content: string) {
    return deflateSync(Buffer.from(content)).toString('hex')
  }

  deflateDecode(content: string) {
    try {
      return inflateSync(Buffer.from(content.replace(/\s+/g, ''), 'hex'), {
        maxOutputLength: ServiceHash.MAX_DECOMPRESSED_BYTES,
      }).toString('utf8')
    } catch {
      return ''
    }
  }

  brotliEncode(content: string) {
    return brotliCompressSync(Buffer.from(content)).toString('hex')
  }

  brotliDecode(content: string) {
    try {
      return brotliDecompressSync(Buffer.from(content.replace(/\s+/g, ''), 'hex'), {
        maxOutputLength: ServiceHash.MAX_DECOMPRESSED_BYTES,
      }).toString('utf8')
    } catch {
      return ''
    }
  }
}

export const serviceHash = new ServiceHash()
