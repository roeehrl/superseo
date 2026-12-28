# The web search is blocked

## When this applies

- The alert "The search of the open web has not worked for 45 minutes".
- "Web search" on Connectors in the admin app says "Failing its check", or names engines that did not answer.
- Research finds nothing, `browser.search` is refused, or conversations on forums without an API stop coming in.

The platform searches with a SearXNG of its own, the service `searxng`. It is free, and it asks real search engines from the
address of this server. An engine that takes the server for a robot shows it a captcha or refuses it.

## What the platform does by itself

- It asks at most once in two seconds, for all organizations together. An engine that showed a captcha is left alone for 15 minutes,
  and for a day when the captcha is one of Cloudflare or Google. DuckDuckGo shows one to a search now and then and answers the next, so the same search is asked once more after 4 seconds.
- While one engine answers, the search works with its results. The others are named under the checks of the connector.
- When none answers, a person or an agent is told so with the time to try again, and jobs wait and come back. No customer is asked to
  connect anything, and "found nothing" is never said in its place.

## What you do

1. What does the check say? Its words are on the page of the connector, and in `outside` of this answer. **Server:**

   ```
   docker compose run --rm ops read connector.list --limit 100
   docker compose ps searxng
   ```

2. **"Web search cannot be reached".** The service is down. Its log says why, and a start again does no harm:

   ```
   journalctl CONTAINER_NAME=superseo-searxng-1 -o cat --since -1h | tail -n 30
   docker compose restart searxng
   ```

3. **"No search engine behind web search answered".** Beside each engine is its reason:

   | It says | It means | Do |
   |---|---|---|
   | `CAPTCHA`, `too many requests` | It was asked too often. It passes, mostly within an hour | Wait. If it comes back each day, see 4 |
   | `access denied`, `HTTP error` for days | It refuses the address of this server | See 4 |
   | `parsing error`, `unexpected crash` | The engine changed its page, and this version of SearXNG cannot read it | See 5 |
   | `timeout`, `HTTP connection error` for all of them | The server has no way out, or its names are not found | `docker compose exec worker node -e "fetch('https://duckduckgo.com').then(r => console.log(r.status))"` |

4. **Other engines.** They are a list in `infra/searxng/settings.yml`: a name under `keep_only`, and a line at the end where SearXNG has it switched off.
   The names are at docs.searxng.org, "Configured Engines". Take one that keeps to `site:`, and try it first: **Mac**, with the changed file,

   ```
   image="$(sed -n 's/^ *image: \(searxng.*\)$/\1/p' infra/compose.yml)"
   docker run --rm --detach --name searxng-try --publish 127.0.0.1:8899:8080 --env SEARXNG_SECRET=try \
     --volume "$PWD/infra/searxng/settings.yml:/etc/searxng/settings.yml:ro" "$image"
   until curl -sf http://127.0.0.1:8899/healthz >/dev/null; do sleep 1; done
   curl 'http://127.0.0.1:8899/search?format=json&q=site:github.com+notes'
   ```

   An engine that did not answer stands under `unresponsive_engines`, at the end. If that is DuckDuckGo with `CAPTCHA`, ask once more after some
   seconds. When you have seen enough: `docker rm --force searxng-try`.

   Then it goes out as a release does. From your Mac an engine may answer that refuses the server. What an engine is asked holds words
   about your products and those of your customers: choose whom you tell them. In the tries of the build, Yandex answered and kept
   to `site:`. It is not switched on, because that choice is yours.
5. **A newer SearXNG.** It has a new image every few days, and an old one loses engine after engine. The line `image:` of the service in
   `infra/compose.yml` has the tag and the digest. `docker buildx imagetools inspect searxng/searxng:<tag>` prints the digest of the new one.
6. **No engine lets this server in any more.** Run the SearXNG at another address, on a machine of the private network, such as one at home. It
   has no sign-in and no limiter, so nobody on the internet may reach it: it listens on the private address of that machine alone, which
   `tailscale ip -4` prints there. It keeps no log, which would hold what your customers searched for. **That machine**, with Docker, in a copy of this repository:

   ```
   address="$(tailscale ip -4)"
   image="$(sed -n 's/^ *image: \(searxng.*\)$/\1/p' infra/compose.yml)"
   docker run --detach --name searxng --restart unless-stopped --log-driver none --publish "$address:8080:8080" \
     --env SEARXNG_SECRET="$(openssl rand -hex 24)" \
     --volume "$PWD/infra/searxng/settings.yml:/etc/searxng/settings.yml:ro" "$image"
   until curl -sf "http://$address:8080/healthz" >/dev/null; do sleep 1; done
   echo "WEB_SEARCH_ORIGIN=http://$address:8080"
   ```

   The last line is what goes into `/opt/superseo/infra/.env`, in the place of the one that is there. Exactly so: with `http://`, with the port, and **with no
   slash at the end**, or the API and the worker do not start. Then on the **Server**, where the first line has to print `200`. Give it the same
   address:

   ```
   docker compose exec worker node -e "fetch('http://<private address>:8080/healthz').then(r => console.log(r.status))"
   docker compose up --detach --wait api worker
   ```

   If they do not come up, put `WEB_SEARCH_ORIGIN=http://searxng:8080` back and run the last line again.

   A paid search service instead is another adapter in the place of `packages/connectors/src/providers/web_search`.

## It is over when

"Check now" on the connector says "Answering", with no reason beside it or with fewer engines that did not answer than before:

```
docker compose run --rm ops call connector.check --connector_id <id>
```
