# Q1 
The approach includes several issues:
1. Both of the old and new instances of this service will run concurrently. Concurrency conflicts will occur when they access the database. The old instance will read the `display_name`, while the new instance will read the `full_name`. If the old column is dropped directly, old instances will crash because they can no longer find it.
2. The approach also lasks a data migration step. If new instance start up before the migration is completed, it will read unexpected data.
3. Dropping a column is a destruction operation. If the new instances have production issue, there would be no change to rollback.

Solution:
We need to expand the database so that the new column and old column exist at the same time. 

1. Add a new `full_name` column to the database while keeping the `display_name`.
2. Release a new version of the application that writes to both columns at the same time.
3. Keep reading from `display_name`.
4. Add a background job to sync existing data from the old `display_name` to the new `full_name` in batches, and ensure data consistency.
5. Release a second version of the application that switches the reading action to the `full_name`.
6. Continue writing in both columns during this stage, so that you can still rollback safely if anything goes wrong.
7. Once this transition period has lasted long enough and proven stable, release another application version that only reads from and writes to the `full_name`, without accessing the `display_name`. Finally, when the online version is all updated to the latest. The database manager can drop the `display_name` column from the database.

# Q2
This approach does not eliminate the race condition, because `A` can still write the old version `status` into the cache. No matter how short the time window is, as long as the outdated status is written into the cache, there is still a risk of it being read incorrectly.

Solution:
The database can be controlled with a version tag.
To be specific：
1. Add a monotonically increasing version number as a column to the database.
2. When request `B` updates the status to REVOKED within a database transaction, it also increments the version number by 1 and commits.
3. Also the modification of the cache should be atomic. So the override operation of the cache will not be interrupted. When A or B wants to override the cache, they have to make sure that the corresponding version number from database is greater than the version stored in the cache. Otherwise, the override operation will be forbidden. 
4. So, every time, both A and B can read the latest data from the cache and will not store outdated data into the cache.

# Q3
Under normal condition, 1000RPS x 20 ms only requires 20 concurrent workers. Since service A has 50 workers, the resources are sufficient to handle the `/report` endpoint.
However, once service B's latency rises to 2000 ms, every call will inevitably timeout and trigger retries, which means each `/report` request results in 4 calls (1 original call and 3 retry calls).

A single `/report` request occupies a worker thread for 400 milliseconds. The RPS was dropped to 125, and all 50 workers are occupied. Besides, because these workers are also shared with other endpoints, the unrelated endpoints are left with no available worker threads, so they are being blocked.

Solution:
The solution mainly focuses on the maximum enabled parallelism of a single endpoint and how to deal with a continuous failed service.
To be specific:
1. Assign a dedicated worker thread pool to the `/report` endpoint or limit the maximum number of workers it can use. This ensures other endpoints can still have enough worker threads available
2. Add a breaker on the call path to Service B. When the timeout rate or error rate exceeds a threshold, the breaker opens, and subsequent report requests fail fast instead of making useless network calls. This avoids tying up worker threads and gives service B enough time to recover. During this period, the report endpoint should return `503 Service Unavailable` to inform the callers that the upstream service is temporarily unavailable and remind them to try later.
3. Avoid blind retries. Limit them to a fixed small number of attempts, or use exponential backoff to retry gradually.
4. The network call to service B can be asynchronous, so worker threads will not be blocked and wasting resources while waiting for responses.


