// FocusTube YouTube helper.
//   GET /api/yt/playlist?list=PL...  -> { items: [{ id, title }] }   (needs YOUTUBE_API_KEY)
//   GET /api/yt/oembed?id=VIDEO_ID   -> { title, author }
// The browser falls back to the YouTube IFrame API when the key is not configured.

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=300' },
  })

export default async (req: Request) => {
  const url = new URL(req.url)
  const route = url.pathname.split('/').pop()

  if (route === 'oembed') {
    const id = url.searchParams.get('id') || ''
    if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return json({ error: 'Invalid video id' }, 400)
    const r = await fetch(
      `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent('https://www.youtube.com/watch?v=' + id)}`,
    )
    if (!r.ok) return json({ error: 'Video not found' }, 404)
    const d = await r.json()
    return json({ title: d.title, author: d.author_name })
  }

  if (route === 'playlist') {
    const list = url.searchParams.get('list') || ''
    if (!/^[A-Za-z0-9_-]{10,64}$/.test(list)) return json({ error: 'Invalid playlist id' }, 400)
    const key = process.env.YOUTUBE_API_KEY
    if (!key) return json({ error: 'YOUTUBE_API_KEY is not configured' }, 501)

    const items: { id: string; title: string }[] = []
    let pageToken = ''
    for (let page = 0; page < 10; page++) {
      const api = new URL('https://www.googleapis.com/youtube/v3/playlistItems')
      api.searchParams.set('part', 'snippet')
      api.searchParams.set('maxResults', '50')
      api.searchParams.set('playlistId', list)
      api.searchParams.set('key', key)
      if (pageToken) api.searchParams.set('pageToken', pageToken)
      const r = await fetch(api)
      if (!r.ok) return json({ error: 'YouTube API request failed' }, 502)
      const d = await r.json()
      for (const it of d.items || []) {
        const id = it?.snippet?.resourceId?.videoId
        const title = it?.snippet?.title
        if (id && title !== 'Private video' && title !== 'Deleted video') items.push({ id, title })
      }
      pageToken = d.nextPageToken
      if (!pageToken) break
    }
    return json({ items, title: null })
  }

  return json({ error: 'Not found' }, 404)
}

export const config = { path: ['/api/yt/playlist', '/api/yt/oembed'] }
