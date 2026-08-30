# FLYRANK POLITE SCRAPER
### Target Classification
site: https://books.toscrape.com/catalogue/category/books/science-fiction_16/index.html
amount: First 3 pages only
data: Book information 
Why it is appropriate: It is to be used as a demonstration 

### run commands
```bash 
    cd src
    npm i 
    node index.js
```

### Politeness rules 
1. Implemented a User-agent introduction in the header
2. Implemented a delay and timeout to be lighter on the server
3. Implemented a cache to prevent unnecessary scraping

_I will not reuse this code on another site without checking its rules and terms first_

### Run report 
{
  "start_time": "2026-08-30T21:47:20.948Z",
  "duration_ms": 29949,
  "pages_fetched": 34,
  "cache_hits": 0,
  "valid_records": 32,
  "invalid_records": 0,
  "failed_pages": 1,
  "failed_page_details": [
    {
      "url": "https://books.toscrape.com/catalogue/this-book-does-not-exist_9999/index.html",
      "reason": "404 for https://books.toscrape.com/catalogue/this-book-does-not-exist_9999/index.html"
    }
  ]
}

### Why this project did not need a browser
It is because the data is already in the HTML the server sends, so a browser would only add cost

### Ethics note
Check if an official API exists first before scraping from a website. If not, make sure you have permission to scrape data from the website and never bypass paywalls, logins, or any sensitive data behind a security layer. Only collect what you need and nothing more. 