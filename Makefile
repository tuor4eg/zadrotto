IMAGE ?= ghcr.io/tuor4eg/zadrotto:latest
MIGRATOR_IMAGE ?= ghcr.io/tuor4eg/zadrotto-migrator:latest
JOBS_IMAGE ?= ghcr.io/tuor4eg/zadrotto-jobs:latest

.PHONY: dev push clean-next clean-docker deploy migrate seed-admin

# Run the local app, scheduler and all worker queues in one terminal.
dev:
	npm run dev:all

# Drop local Next.js build/cache artifacts before building Docker images.
clean-next:
	npm run clean:next

# Remove dangling images that are not referenced by any container.
# Keep all containers, tagged images, volumes, and build cache.
clean-docker:
	docker image prune --force

# Build images locally and push them to the registry.
push: clean-next
	@set -a; . ./.env; set +a; \
		test -n "$$SITE_URL" || { echo "SITE_URL is required in .env"; exit 1; }; \
		docker build --build-arg SITE_URL="$$SITE_URL" -t $(IMAGE) .
	docker build \
		--target migrator \
		-t $(MIGRATOR_IMAGE) .
	docker build \
		--target jobs-runner \
		-t $(JOBS_IMAGE) .
	docker push $(IMAGE)
	docker push $(MIGRATOR_IMAGE)
	docker push $(JOBS_IMAGE)
	$(MAKE) clean-docker

# Pull fresh runtime images and restart the application with background workers.
deploy:
	docker compose pull app jobs-scheduler jobs-worker-critical jobs-worker-interactive jobs-worker-background
	docker compose up -d --remove-orphans app jobs-scheduler jobs-worker-critical jobs-worker-interactive jobs-worker-background
	$(MAKE) clean-docker

# Pull the fresh migrator image and apply migrations.
migrate:
	docker compose --profile migrate pull migrate
	docker compose --profile migrate run --rm migrate

# Create the first admin user when the database is empty.
seed-admin:
	docker compose --profile seed pull seed-admin
	docker compose --profile seed run --rm seed-admin
