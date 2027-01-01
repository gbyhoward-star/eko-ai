// 驗收用：會出錯的來源（HTTP 500、不是 RSS、轉址到未核准網域、正常但文章網址是 javascript:）
import http from 'node:http';
http.createServer((q, s) => { const p = q.url;
  if (p === '/500') { s.writeHead(500); return s.end('x'); } if (p === '/html') { s.writeHead(200, { 'content-type': 'text/html' }); return s.end('<html><body>hi</body></html>'); }
  if (p === '/redir') { s.writeHead(302, { location: 'https://evil.example/feed.xml' }); return s.end(); } if (p === '/redir-http') { s.writeHead(302, { location: 'http://169.254.169.254/latest' }); return s.end(); }
  if (p === '/big') { s.writeHead(200, { 'content-type': 'text/xml' }); return s.end('<rss>' + ' '.repeat(2200000)); }
  if (p === '/xss') { s.writeHead(200, { 'content-type': 'text/xml' }); return s.end('<rss><channel><item><title>CBAM &lt;img src=x onerror="window.__x=1"&gt; &amp;lt;script&amp;gt;window.__x=1&amp;lt;/script&amp;gt;</title><link>https://feeds.example/a</link><description>x</description></item><item><title>CBAM js</title><link>javascript:alert(1)</link></item></channel></rss>'); }
  s.writeHead(404); s.end();
}).listen(Number(process.env.PORT), () => console.log('ready'));
