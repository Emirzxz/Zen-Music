/**
 * Musicmu Full Music & YouTube Scraper
 * Creator: IzzXd
 * Base: https://www.musicmu.my.id
 * Saluran: https://whatsapp.com/channel/0029VbDyL6d9RZAh3JjEM325
 * Note: pliss guys jangan di klaim 100% buatan lu, lu boleh kok modifikasi trs share lagi tapi tolong jangan ilangin header creator sama ch-nya
 */

const fs = require('fs');
const crypto = require('crypto');
const axios = require('axios');

const _p = ["fJMupwGtP5IrlSHzB608x3nEdfsErTvFeMd081GnP5Ap", "w3XyVqs9w32RI6cD+GrEeJYnpgT4PsEolCOiAao8xw=="];
const _k = [0x4d, 0xa1, 0x17, 0xc3, 0x62, 0x9e, 0x0b, 0xf4];

function _ld() {
    const raw = Buffer.from(_p.join(''), 'base64');
    const out = Buffer.alloc(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw[i] ^ _k[i % _k.length];
    return out.toString('utf8');
}

function _hd() {
    try {
        const src = fs.readFileSync(__filename, 'utf8');
        const m = src.match(/^\s*\/\*\*[\s\S]*?\*\//);
        if (!m) return '';
        const keys = ['Creator:', 'Saluran:', 'Note:'];
        const lines = m[0].split('\n').map(l => l.replace(/^\s*\*?\s*/, '').replace(/\s+/g, ''));
        const pick = keys.map(k => lines.find(l => l.startsWith(k)));
        if (pick.some(x => !x)) return '';
        return crypto.createHash('sha256').update(pick.join('')).digest('hex');
    } catch (_) {
        return '';
    }
}

function _ck() {
    const h = _hd();
    if (!h || h !== _ld()) throw new Error('ctx invalid');
}

const CREATOR = 'IzzXd';
const SALURAN = 'https://whatsapp.com/channel/0029VbDyL6d9RZAh3JjEM325';
const BASE_URL = 'https://www.musicmu.my.id/api/a';

function ok(t0, data) {
    return {
        Creator: CREATOR,
        Saluran: SALURAN,
        time: `${Date.now() - t0}ms`,
        status: true,
        result: data
    };
}

function fail(t0, err) {
    return {
        Creator: CREATOR,
        Saluran: SALURAN,
        time: `${Date.now() - t0}ms`,
        status: false,
        error: err && err.message ? err.message : String(err)
    };
}

async function apiRequest(op, params = {}, options = {}) {
    _ck();
    const res = await axios({
        url: BASE_URL,
        method: options.method || 'GET',
        params: options.method === 'POST' ? { op } : { op, ...params },
        data: options.method === 'POST' ? params : undefined,
        timeout: options.timeout || 25000,
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
            'Referer': 'https://www.musicmu.my.id/'
        }
    });
    return res.data;
}

async function search(q, soft = false) {
    _ck();
    const t0 = Date.now();
    try {
        if (!q) throw new Error('Query pencarian wajib diisi');
        const data = await apiRequest('search', soft ? { q, soft: 1 } : { q });
        return ok(t0, data);
    } catch (e) {
        return fail(t0, e);
    }
}

async function suggest(q) {
    _ck();
    const t0 = Date.now();
    try {
        if (!q) throw new Error('Query suggest wajib diisi');
        const data = await apiRequest('suggest', { q });
        return ok(t0, data);
    } catch (e) {
        return fail(t0, e);
    }
}

async function trending() {
    _ck();
    const t0 = Date.now();
    try {
        const data = await apiRequest('trending');
        return ok(t0, data);
    } catch (e) {
        return fail(t0, e);
    }
}

async function ythome() {
    _ck();
    const t0 = Date.now();
    try {
        const data = await apiRequest('ythome', { v: 3 });
        return ok(t0, data);
    } catch (e) {
        return fail(t0, e);
    }
}

async function audio(id) {
    _ck();
    const t0 = Date.now();
    try {
        if (!id) throw new Error('ID lagu wajib diisi');
        const data = await apiRequest('audio', { id });
        return ok(t0, data);
    } catch (e) {
        return fail(t0, e);
    }
}

async function track(id) {
    _ck();
    const t0 = Date.now();
    try {
        if (!id) throw new Error('ID track wajib diisi');
        const data = await apiRequest('track', { id });
        return ok(t0, data);
    } catch (e) {
        return fail(t0, e);
    }
}

async function radio(id) {
    _ck();
    const t0 = Date.now();
    try {
        if (!id) throw new Error('ID radio/lagu wajib diisi');
        const data = await apiRequest('radio', { id });
        return ok(t0, data);
    } catch (e) {
        return fail(t0, e);
    }
}

async function lyrics(title, artist = '') {
    _ck();
    const t0 = Date.now();
    try {
        if (!title) throw new Error('Judul lagu wajib diisi');
        const params = artist ? { title, artist } : { title };
        const data = await apiRequest('lyrics', params);
        return ok(t0, data);
    } catch (e) {
        return fail(t0, e);
    }
}

async function translate(text, to = 'id') {
    _ck();
    const t0 = Date.now();
    try {
        if (!text) throw new Error('Teks wajib diisi');
        const data = await apiRequest('translate', { text, to }, { method: 'POST' });
        return ok(t0, data);
    } catch (e) {
        return fail(t0, e);
    }
}

async function spotify(u) {
    _ck();
    const t0 = Date.now();
    try {
        if (!u) throw new Error('URL Spotify wajib diisi');
        const data = await apiRequest('spotify', { u });
        return ok(t0, data);
    } catch (e) {
        return fail(t0, e);
    }
}

async function ytsearch(q) {
    _ck();
    const t0 = Date.now();
    try {
        if (!q) throw new Error('Query YouTube wajib diisi');
        const data = await apiRequest('ytsearch', { q });
        return ok(t0, data);
    } catch (e) {
        return fail(t0, e);
    }
}

async function ytart(b) {
    _ck();
    const t0 = Date.now();
    try {
        if (!b) throw new Error('Browse ID artis wajib diisi');
        const data = await apiRequest('ytart', { b });
        return ok(t0, data);
    } catch (e) {
        return fail(t0, e);
    }
}

async function ytlist(b) {
    _ck();
    const t0 = Date.now();
    try {
        if (!b) throw new Error('Browse ID playlist wajib diisi');
        const data = await apiRequest('ytlist', { b });
        return ok(t0, data);
    } catch (e) {
        return fail(t0, e);
    }
}

async function vsearch(k) {
    _ck();
    const t0 = Date.now();
    try {
        if (!k) throw new Error('Keyword video wajib diisi');
        const data = await apiRequest('vsearch', { k });
        return ok(t0, data);
    } catch (e) {
        return fail(t0, e);
    }
}

async function vshorts(q) {
    _ck();
    const t0 = Date.now();
    try {
        if (!q) throw new Error('Query shorts wajib diisi');
        const data = await apiRequest('vshorts', { q });
        return ok(t0, data);
    } catch (e) {
        return fail(t0, e);
    }
}

async function vinfo(id) {
    _ck();
    const t0 = Date.now();
    try {
        if (!id) throw new Error('ID video wajib diisi');
        const data = await apiRequest('vinfo', { id });
        return ok(t0, data);
    } catch (e) {
        return fail(t0, e);
    }
}

async function vcomm(id) {
    _ck();
    const t0 = Date.now();
    try {
        if (!id) throw new Error('ID video wajib diisi');
        const data = await apiRequest('vcomm', { id });
        return ok(t0, data);
    } catch (e) {
        return fail(t0, e);
    }
}

async function vchan(id) {
    _ck();
    const t0 = Date.now();
    try {
        if (!id) throw new Error('ID channel wajib diisi');
        const data = await apiRequest('vchan', { id });
        return ok(t0, data);
    } catch (e) {
        return fail(t0, e);
    }
}

async function vid(id) {
    _ck();
    const t0 = Date.now();
    try {
        if (!id) throw new Error('ID video wajib diisi');
        const data = await apiRequest('vid', { id });
        return ok(t0, data);
    } catch (e) {
        return fail(t0, e);
    }
}

async function ask(q) {
    _ck();
    const t0 = Date.now();
    try {
        if (!q) throw new Error('Pertanyaan wajib diisi');
        const data = await apiRequest('ask', { q });
        return ok(t0, data);
    } catch (e) {
        return fail(t0, e);
    }
}

async function sum(q) {
    _ck();
    const t0 = Date.now();
    try {
        if (!q) throw new Error('Query ringkasan wajib diisi');
        const data = await apiRequest('sum', { q });
        return ok(t0, data);
    } catch (e) {
        return fail(t0, e);
    }
}

async function aichat(message) {
    _ck();
    const t0 = Date.now();
    try {
        if (!message) throw new Error('Pesan AI chat wajib diisi');
        const data = await apiRequest('aichat', { message }, { method: 'POST' });
        return ok(t0, data);
    } catch (e) {
        return fail(t0, e);
    }
}

function printUsage() {
    console.log('Usage:');
    console.log(' node musicmu.js search <query>');
    console.log(' node musicmu.js suggest <query>');
    console.log(' node musicmu.js trending');
    console.log(' node musicmu.js ythome');
    console.log(' node musicmu.js audio <id>');
    console.log(' node musicmu.js track <id>');
    console.log(' node musicmu.js radio <id>');
    console.log(' node musicmu.js lyrics <title> [artist]');
    console.log(' node musicmu.js translate <text> [to]');
    console.log(' node musicmu.js spotify <url>');
    console.log(' node musicmu.js ytsearch <query>');
    console.log(' node musicmu.js ytart <browseId>');
    console.log(' node musicmu.js ytlist <browseId>');
    console.log(' node musicmu.js vsearch <keyword>');
    console.log(' node musicmu.js vshorts <query>');
    console.log(' node musicmu.js vinfo <id>');
    console.log(' node musicmu.js vcomm <id>');
    console.log(' node musicmu.js vchan <id>');
    console.log(' node musicmu.js vid <id>');
    console.log(' node musicmu.js ask <query>');
    console.log(' node musicmu.js sum <query>');
    console.log(' node musicmu.js aichat <message>');
}

async function main() {
    const [, , action, ...rest] = process.argv;
    if (!action) {
        printUsage();
        process.exit(1);
    }
    const arg1 = rest[0];
    const argAll = rest.join(' ');
    const actions = {
        search: () => search(argAll),
        suggest: () => suggest(argAll),
        trending: () => trending(),
        ythome: () => ythome(),
        audio: () => audio(arg1),
        track: () => track(arg1),
        radio: () => radio(arg1),
        lyrics: () => lyrics(rest[0], rest.slice(1).join(' ')),
        translate: () => translate(rest[0], rest[1] || 'id'),
        spotify: () => spotify(arg1),
        ytsearch: () => ytsearch(argAll),
        ytart: () => ytart(arg1),
        ytlist: () => ytlist(arg1),
        vsearch: () => vsearch(argAll),
        vshorts: () => vshorts(argAll),
        vinfo: () => vinfo(arg1),
        vcomm: () => vcomm(arg1),
        vchan: () => vchan(arg1),
        vid: () => vid(arg1),
        ask: () => ask(argAll),
        sum: () => sum(argAll),
        aichat: () => aichat(argAll)
    };

    if (!actions[action]) {
        printUsage();
        process.exit(1);
    }

    const res = await actions[action]();
    console.log(JSON.stringify(res, null, 2));
}

if (require.main === module) {
    main();
}

module.exports = {
    apiRequest,
    search,
    suggest,
    trending,
    ythome,
    audio,
    track,
    radio,
    lyrics,
    translate,
    spotify,
    ytsearch,
    ytart,
    ytlist,
    vsearch,
    vshorts,
    vinfo,
    vcomm,
    vchan,
    vid,
    ask,
    sum,
    aichat
};
