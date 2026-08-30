const fs = require('fs/promises')
const path = require('path')
const cheerio = require('cheerio')
const { z } = require('zod')

const BaseUrl = 'https://books.toscrape.com/catalogue/category/books/mystery_3/index.html'
const userAgent = 'FlyRankInternshipA9/1.0 (+https://github.com/ayolaww/scraper)'
const delayMs = 500
const retryDelayMs = 1000

const TEST_INJECT_FAKE_URL = true

const BookRecordSchema = z.object({
    title: z.string().min(1),
    product_url: z.string().url(),
    price_text: z.string(),
    price_gbp: z.number(),
    availability_text: z.string(),
    rating_text: z.string().nullable(),
    description: z.string().nullable(),
    source_page: z.string().url(),
    fetched_at: z.string().datetime()
})

function parsePrice(priceText) {
    const numeric = priceText.replace(/[^0-9.]/g, '')
    const value = parseFloat(numeric)
    return Number.isNaN(value) ? null : value
}

class FetchError extends Error {
    constructor(message, kind) {
        super(message)
        this.kind = kind
    }
}

async function getRobotsText(){
    const url = 'https://books.toscrape.com/robots.txt'
    try{
        const response = await fetch(url)
        if (response.status == 404){
              console.log("No robots found")
              return
        }
        if(!response.ok){
            throw new Error(`HTTP error! Status: ${response.status}`)
        }
        const data = await response.text() // was .json() — robots.txt is plain text
        console.log(`robots.txt loaded — ${data.length} chars`)
    } catch (err){
        console.error('fetch failed:', err)
    }
}

async function attemptFetch(url) {
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 5000)

    try {
        const response = await fetch(url, {
            headers: { 'User-Agent': userAgent },
            signal: controller.signal
        })
        clearTimeout(timeoutId)

        if (response.status === 404) throw new FetchError(`404 for ${url}`, 'not_found')
        if (response.status === 403) throw new FetchError(`403 for ${url}`, 'forbidden')
        if (response.status >= 500) throw new FetchError(`Server error ${response.status} for ${url}`, 'server_error')
        if (!response.ok) throw new FetchError(`Unexpected status ${response.status} for ${url}`, 'other')

        return response
    } catch (err) {
        clearTimeout(timeoutId)
        if (err.name === 'AbortError') throw new FetchError(`Timeout for ${url}`, 'timeout')
        throw err
    }
}

async function fetchPage(url, cacheFilename, stats) {
    const cachePath = path.join('cache', cacheFilename)

    try {
        const cached = await fs.readFile(cachePath, 'utf-8')
        console.log(`CACHE HIT ${cacheFilename} - ${Buffer.byteLength(cached, 'utf-8')} bytes`)
        stats.cacheHits++
        return { html: cached, fromCache: true }
    } catch {
        // not cached — fall through to network
    }

    const RETRYABLE = new Set(['timeout', 'server_error'])
    let lastErr

    for (let attempt = 1; attempt <= 2; attempt++) {
        try {
            const response = await attemptFetch(url)
            const html = await response.text()
            console.log(`FETCH ${cacheFilename} — ${Buffer.byteLength(html, 'utf-8')} bytes`)
            stats.pagesFetched++

            await fs.mkdir('cache', { recursive: true })
            await fs.writeFile(cachePath, html, 'utf-8')

            return { html, fromCache: false }
        } catch (err) {
            lastErr = err
            const kind = err.kind || 'other'
            const canRetry = attempt === 1 && RETRYABLE.has(kind)
            if (canRetry) {
                console.log(`Retrying after ${kind}: ${url}`)
                await new Promise(resolve => setTimeout(resolve, retryDelayMs))
                continue
            }
            break
        }
    }

    throw lastErr
}

async function crawlCatalogue(stats) {
    const linkMap = new Map()
    let pageUrl = BaseUrl
    let pageNum = 1

    while (pageUrl) {
        const cacheFilename = `catalogue-page-${pageNum}.html`
        const { html, fromCache } = await fetchPage(pageUrl, cacheFilename, stats)

        if (!fromCache) {
            await new Promise(resolve => setTimeout(resolve, delayMs))
        }

        const $ = cheerio.load(html)

        $('article.product_pod h3 a').each((_, el) => {
            const href = $(el).attr('href')
            const absoluteUrl = new URL(href, pageUrl).href
            if (!linkMap.has(absoluteUrl)) {
                linkMap.set(absoluteUrl, pageUrl)
            }
        })

        const nextHref = $('li.next a').attr('href')
        pageUrl = nextHref ? new URL(nextHref, pageUrl).href : null
        pageNum++
    }

    const cataloguePages = pageNum - 1
    console.log(`catalogue_pages=${cataloguePages} discovered=${linkMap.size} unique_urls=${linkMap.size}`)

    return [...linkMap.entries()].map(([url, sourcePage]) => ({ url, sourcePage }))
}

async function scrapeBookPage(bookUrl, sourcePage, stats) {
    const parts = bookUrl.split('/').filter(Boolean)
    const slug = parts[parts.length - 2]
    const cacheFilename = `book-${slug}.html`

    const { html, fromCache } = await fetchPage(bookUrl, cacheFilename, stats)

    if (!fromCache) {
        await new Promise(resolve => setTimeout(resolve, delayMs))
    }

    const $ = cheerio.load(html)
    const product = $('.product_page')

    const title = product.find('.product_main h1').text().trim()
    const priceText = product.find('.product_main .price_color').text().trim()
    const priceGbp = parsePrice(priceText)
    const availabilityText = product.find('.product_main .availability').text().trim()

    const ratingClass = product.find('.product_main p.star-rating').attr('class') || ''
    const ratingText = ratingClass.replace('star-rating', '').trim() || null

    const descriptionEl = product.find('#product_description ~ p')
    const description = descriptionEl.length ? descriptionEl.text().trim() : null

    return {
        title,
        product_url: bookUrl,
        price_text: priceText,
        price_gbp: priceGbp,
        availability_text: availabilityText,
        rating_text: ratingText,
        description,
        source_page: sourcePage,
        fetched_at: new Date().toISOString()
    }
}

async function scrapeAllBooks(bookLinksWithSource, stats) {
    const records = []

    for (const { url, sourcePage } of bookLinksWithSource) {
        try {
            const record = await scrapeBookPage(url, sourcePage, stats)
            records.push(record)
        } catch (err) {
            console.error(`SKIPPED ${url} — ${err.message}`)
            stats.failedPages.push({ url, reason: err.message })
        }
    }

    return records
}

function validateAndSplit(records) {
    const byUrl = new Map()
    for (const record of records) {
        byUrl.set(record.product_url, record)
    }

    const good = []
    const errors = []

    for (const record of byUrl.values()) {
        const result = BookRecordSchema.safeParse(record)
        if (result.success) {
            good.push(result.data)
        } else {
            errors.push({
                record,
                reason: result.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ')
            })
        }
    }

    return { good, errors }
}

async function writeOutput(good, errors) {
    await fs.mkdir('output', { recursive: true })
    await fs.writeFile('output/books.json', JSON.stringify(good, null, 2), 'utf-8')
    await fs.writeFile('errors.json', JSON.stringify(errors, null, 2), 'utf-8')
    console.log(`books_written=${good.length} errors_written=${errors.length}`)
}

async function writeRunReport(stats, validCount, invalidCount) {
    const durationMs = Date.now() - stats.startTime.getTime()

    const report = {
        start_time: stats.startTime.toISOString(),
        duration_ms: durationMs,
        pages_fetched: stats.pagesFetched,
        cache_hits: stats.cacheHits,
        valid_records: validCount,
        invalid_records: invalidCount,
        failed_pages: stats.failedPages.length,
        failed_page_details: stats.failedPages
    }

    await fs.mkdir('output', { recursive: true })
    await fs.writeFile('output/run-report.json', JSON.stringify(report, null, 2), 'utf-8')
    console.log(`failed_pages=${stats.failedPages.length}`)
}

async function main() {
    const stats = {
        startTime: new Date(),
        pagesFetched: 0,
        cacheHits: 0,
        failedPages: []
    }

    await getRobotsText()

    const bookLinks = await crawlCatalogue(stats)

    if (TEST_INJECT_FAKE_URL) {
        bookLinks.push({
            url: 'https://books.toscrape.com/catalogue/this-book-does-not-exist_9999/index.html',
            sourcePage: BaseUrl
        })
    }

    const records = await scrapeAllBooks(bookLinks, stats)
    const { good, errors } = validateAndSplit(records)

    await writeOutput(good, errors)
    await writeRunReport(stats, good.length, errors.length)

    console.log(JSON.stringify(good[0], null, 2))
    console.log(`detail_pages=${records.length}`)
}

main().catch(err => {
    console.error('Run failed:', err.message)
})