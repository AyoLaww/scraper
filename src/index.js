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