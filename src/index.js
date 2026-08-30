const fs = require('fs/promises')
const path = require('path')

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

async function getCatPage(){
    const url = 'https://books.toscrape.com/catalogue/category/books/science-fiction_16/index.html'
    const cachePath = path.join('cache', 'catalogue-page-1.html')

    try {
        const cached = await fs.readFile(cachePath, 'utf-8')
        console.log('CACHE HIT')
        console.log(`Size: ${Buffer.byteLength(cached, 'utf-8')} bytes`)
        return cached
    } catch {

    }

    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 5000)

    try {
        const response = await fetch(url, {
            headers: {
                'User-Agent': 'FlyRankInternshipA9/1.0 (+https://github.com/ayolaww/scraper)'
            }, 
            signal: controller.signal
        })

        clearTimeout(timeoutId)

        if (response.status !== 200){
            throw new Error(`Failed fetch. Status: ${response.status}`)
        }

        const html = await response.text()

        await fs.mkdir('cache', {recursive: true})
        await fs.writeFile(cachePath, html, 'utf8')
        console.log('FETCH')
        console.log(`Size: ${Buffer.byteLength(html, 'utf-8')} bytes`)

        return html 
    } catch (err) {
        clearTimeout(timeoutId)
        console.error('Request failed: ', err.message)
    }
}

getCatPage()