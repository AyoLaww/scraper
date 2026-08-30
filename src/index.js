const fs = require('fs/promises')
const path = require('path')
const cheerio = require('cheerio')

const BASE_URL = 'https://books.toscrape.com/catalogue/category/books/mystery_3/index.html'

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

getRobotsText()

async function fetchPage(url, cacheFileName){
    const cachePath = path.join('cache', cacheFileName)

    try{
        const cached = await fs.readFile(cachePath, 'utf-8')
        console.log(`[cache] ${cacheFileName} - ${Buffer.byteLength(cached, 'utf-8')} bytes`)
        return {html: cached, fromCache: true}

    } catch {

    }

    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 5000)

    const response = await fetch(url, {
        headers: {
            'User-Agent': 'FlyRankInternshipA9/1.0 (+https://github.com/AyoLaww/scraper)'
        },
        signal: controller.signal
    })
    clearTimeout(timeoutId)

    if(response.status !== 200){
        throw new Error(`Failed fetch. Status: ${response.status} for ${url}`)
    }

    const html = await response.text()
    console.log(`[network] ${cacheFileName} - ${Buffer.byteLength(html, 'utf-8')} bytes`)

    await fs.mkdir('cache', {recursive: true})
    await fs.writeFile(cachePath, html, 'utf-8')

    return {html, fromCache: false}

}

async function crawlCat(){
    const allLinks = new Set()
    let pageUrl = BASE_URL
    let pageNum = 1

    while (pageUrl) {
        const cacheFileName = `catalogue-page-${pageNum}.html`
        const {html, fromCache} = await fetchPage(pageUrl, cacheFileName)

        if(!fromCache){
            await new Promise(resolve => setTimeout(resolve, 500))
        }

        const $ = cheerio.load(html)

        $('article.product_pod h3 a').each((_, el) => {
            const href = $(el).attr('href')
            const absoluteUrl = new URL(href, pageUrl).href
            allLinks.add(absoluteUrl)
        })

        const nextHref = $('li.next a').attr('href')
        pageUrl = nextHref ? new URL(nextHref, pageUrl).href : null
        pageNum++
    }

    console.log(`catalogue_pages=${pageNum - 1} discovered=${allLinks.size} unique_urls=${allLinks.size}`)
    return [...allLinks]
}

crawlCat()