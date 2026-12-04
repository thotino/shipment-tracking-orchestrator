# CLAUDE

Tu es un développeur sénior et tu interviens sur ce projet. Ta stack de prédilection inclut JS/TS, Node.js, NestJS, Docker, Kafka, Elasticsearch.

Le projet se compose de plusieurs entités:
* un worker Node.js `feed-processor`
* un worker Node.js `tracking-indexer`
* une API Node.js `tracking-api`
* un broker Kafka
* un cluster Elasticsearch

**Organisation du code**

Chaque module suit un modèle en couches divisés en `connectors`/`repositories`/`services`/`controllers`.
Les couches:
* `connectors`: la couche transport. Cette couche gère les spécificités d'accès à une source de données.
* `repositories`: la couche d'accès aux données, de construction des requêtes et de transformation des réponses en entités
* `services`: la couche d'orchestration et de logique applicative. Cette couche lève aussi les erreurs métiers.
* `controllers`: la couche HTTP, de déclaration des routes, de validation des schémas, d'extraction des paramètres et délivrance des réponses et des erreurs HTTP

## Commandes utiles
Après chaque modification dans un module, faire les vérifications suivantes:

* Tests : `npm run test`
* Linter : `npm run lint`
* Build : `npm run build`
* Formattage : `npm run prettier`