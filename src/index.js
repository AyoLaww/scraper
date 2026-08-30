const fs = require('fs/promises')
const path = require('path')
const cheerio = require('cheerio')
const { z } = require('zod')

const BaseUrl = 'https://books.toscrape.com/catalogue/category/books/mystery_3/index.html'
const userAgent = 'FlyRankInternshipA9/1.0 (+https://github.com/ayolaww/scraper)'
const delayMs = 500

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
    // "£51.77" -> 51.77 — strip everything that isn't a digit or a dot
    const numeric = priceText.replace(/[^0-9.]/g, '')
    const value = parseFloat(numeric)
    return Number.isNaN(value) ? null : value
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
        const data = await response.json()
        console.log('Success:', data )
    } catch (err){
        console.error('fetch failed:', err)
    }
}

async function fetchPage(url, cacheFilename) {
    const cachePath = path.join('cache', cacheFilename)

    try {
        const cached = await fs.readFile(cachePath, 'utf-8')
        console.log(`CACHE HIT ${cacheFilename} - ${Buffer.byteLength(cached, 'utf-8')} bytes`)
        return { html: cached, fromCache: true }
    } catch {
        
    }

    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 5000)

    const response = await fetch(url, {
        headers: { 'User-Agent': userAgent },
        signal: controller.signal
    })
    clearTimeout(timeoutId)

    if (response.status !== 200) {
        throw new Error(`Failed fetch. Status ${response.status} for ${url}`)
    }

    const html = await response.text()
    console.log(`FETCH ${cacheFilename} — ${Buffer.byteLength(html, 'utf-8')} bytes`)

    await fs.mkdir('cache', { recursive: true })
    await fs.writeFile(cachePath, html, 'utf-8')

    return { html, fromCache: false }
}

async function crawlCatalogue() {
    const linkMap = new Map()
    let pageUrl = BaseUrl
    let pageNum = 1

    while (pageUrl) {
        const cacheFilename = `catalogue-page-${pageNum}.html`
        const { html, fromCache } = await fetchPage(pageUrl, cacheFilename)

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

async function scrapeBookPage(bookUrl, sourcePage) {
    const parts = bookUrl.split('/').filter(Boolean)
    const slug = parts[parts.length - 2]
    const cacheFilename = `book-${slug}.html`

    const { html, fromCache } = await fetchPage(bookUrl, cacheFilename)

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

async function scrapeAllBooks(bookLinksWithSource) {
    const records = []
    for (const { url, sourcePage } of bookLinksWithSource) {
        const record = await scrapeBookPage(url, sourcePage)
        records.push(record)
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

async function main() {
    await getRobotsText()

    const bookLinks = await crawlCatalogue()
    const records = await scrapeAllBooks(bookLinks)
    const { good, errors } = validateAndSplit(records)

    await writeOutput(good, errors)

    console.log(JSON.stringify(good[0], null, 2))
    console.log(`detail_pages=${records.length}`)
}

main().catch(err => {
    console.error('Run failed:', err.message)
})