import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('./index.html', import.meta.url), 'utf8');
const seoulDay = (now = new Date()) => new Date(now.getTime() + 9 * 3600000).toISOString().slice(0, 10);
const marketNumber = value => {
  if (value == null || String(value).trim() === '') return NaN;
  return Number(String(value).replaceAll(',', ''));
};

export function parseCompanyQuote(rows, company, today) {
  const latest = rows[0];
  const date = latest?.localTradedAt;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today) throw Error('Invalid quote date');
  const rate = marketNumber(latest.fluctuationsRatio);
  const price = marketNumber(latest.closePrice);
  const difference = marketNumber(latest.compareToPreviousClosePrice);
  // Use the same quote's reference price. Other rows may include a different market session.
  const reference = price - difference;
  if (!(price > 0 && reference > 0 && Number.isFinite(rate)) ||
      Math.abs(rate) > 100 || Math.abs(rate - (difference / reference * 100)) > 0.011) {
    throw Error('Invalid quote rate');
  }
  return {company, date, rate};
}

async function stockQuotes(today) {
  const entries = Object.entries(companies);
  const results = await Promise.allSettled(entries.map(async ([id, [code, company]]) => {
    const response = await fetch(
      `https://m.stock.naver.com/api/stock/${code}/price?pageSize=2&page=1`,
      {headers: {Accept: 'application/json'}, signal: AbortSignal.timeout(12000)}
    );
    if (!response.ok) throw Error(`Quote feed ${response.status}`);
    return [id, parseCompanyQuote(await response.json(), company, today)];
  }));
  const quotes = Object.fromEntries(results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []));
  const unavailable = entries.filter((entry, i) => results[i].status === 'rejected').map(([id]) => id);
  if (unavailable.length === entries.length) throw Error('Stock quote feed unavailable');
  return {today, quotes, unavailable};
}

const companies = {
  stk_1: ['005930', '삼성전자'],
  stk_2: ['005380', '현대차'],
  stk_3: ['035420', '네이버'],
  stk_4: ['003230', '삼양식품'],
  stk_5: ['068270', '셀트리온']
};
let newsCache;
let pendingNews;

async function fetchCompanyNews([code, name]) {
  const response = await fetch(
    `https://m.stock.naver.com/api/news/stock/${code}?pageSize=12&page=1`,
    {headers: {Accept: 'application/json'}, signal: AbortSignal.timeout(10000)}
  );
  if (!response.ok) throw new Error(`News feed ${response.status}`);
  const groups = await response.json();
  const items = groups.flatMap(group => group.items ?? []);
  // 종목 뉴스 목록에는 같은 업종의 기사도 섞일 수 있다.
  const article = items.find(item =>
    typeof item.title === 'string' && item.title.trim() &&
    (item.title.includes(name) || String(item.body ?? '').includes(name)) &&
    /^\d{3}$/.test(item.officeId) && /^\d{10}$/.test(item.articleId) &&
    /^\d{12}$/.test(item.datetime)
  );
  if (!article) return null;
  return {
    company: name,
    title: article.title,
    publisher: String(article.officeName ?? ''),
    date: article.datetime.replace(/^(\d{4})(\d{2})(\d{2}).*$/, '$1-$2-$3'),
    url: `https://n.news.naver.com/mnews/article/${article.officeId}/${article.articleId}`
  };
}

async function stockNews() {
  if (newsCache?.until > Date.now()) return newsCache.data;
  if (!pendingNews) {
    pendingNews = (async () => {
      const ids = Object.keys(companies);
      const results = await Promise.allSettled(ids.map(id => fetchCompanyNews(companies[id])));
      if (results.every(result => result.status === 'rejected')) throw new Error('News feed unavailable');
      const articles = Object.fromEntries(ids.flatMap((id, index) => {
        const result = results[index];
        return result.status === 'fulfilled' && result.value ? [[id, result.value]] : [];
      }));
      const data = {articles, unavailable: ids.filter((id, index) => results[index].status === 'rejected')};
      newsCache = {data, until: Date.now() + (data.unavailable.length ? 60000 : 600000)};
      return data;
    })().finally(() => { pendingNews = null; });
  }
  return pendingNews;
}

export default {
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === '/api/stock-news') {
      try {
        return Response.json(await stockNews(), {headers: {'Cache-Control': 'private, max-age=60'}});
      } catch (error) {
        console.warn('Stock news', error.message);
        return Response.json({error: '기사 조회 실패'}, {status: 502, headers: {'Cache-Control': 'no-store'}});
      }
    }
    if (path === '/api/stock-quotes') {
      const headers = {'Cache-Control': 'no-store'};
      try {
        return Response.json(await stockQuotes(seoulDay()), {headers});
      } catch (error) {
        console.warn('Stock quotes', error.message);
        return Response.json({error: '종목별 시세 조회 실패'}, {status: 502, headers});
      }
    }
    if (path !== '/' && path !== '/index.html') return new Response('Not found',{status:404});
    return new Response(html,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache'}});
  }
};
