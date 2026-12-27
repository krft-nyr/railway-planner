import argparse
import json
from pathlib import Path

import osmium


def is_station(tags):
    values = {
        tags.get("railway"),
        tags.get("disused:railway"),
        tags.get("abandoned:railway"),
    }

    return (
        bool(values & {"station", "halt"})
        or tags.get("public_transport") == "station"
        and tags.get("train") == "yes"
    )


class RelationExtractor(osmium.SimpleHandler):
    def __init__(self, relation_ids):
        super().__init__()

        self.relation_ids = set(relation_ids)
        self.relations = []


    def relation(self, relation):
        if relation.id not in self.relation_ids:
            return

        self.relations.append({
            "id": relation.id,
            "tags": dict(relation.tags),

            "wayIds": list(dict.fromkeys(
                member.ref
                for member in relation.members
                if member.type == "w"
            )),

            "nodeIds": [
                member.ref
                for member in relation.members
                if member.type == "n"
            ],

            "childRelationIds": [
                member.ref
                for member in relation.members
                if member.type == "r"
            ],
        })


class DataExtractor(osmium.SimpleHandler):
    def __init__(self, way_ids):
        super().__init__()

        self.way_ids = set(way_ids)

        self.ways = []
        self.stations = []
        self.invalid_ways = []


    def way(self, way):
        if way.id not in self.way_ids:
            return

        nodes = []

        for node in way.nodes:
            if not node.location.valid():
                self.invalid_ways.append(way.id)
                return

            nodes.append({
                "id": node.ref,

                "coordinate": [
                    node.location.lon,
                    node.location.lat,
                ],
            })

        self.ways.append({
            "id": way.id,
            "tags": dict(way.tags),
            "nodes": nodes,
        })


    def node(self, node):
        tags = dict(node.tags)

        if not is_station(tags):
            return

        if not node.location.valid():
            return

        self.stations.append({
            "id": node.id,

            "coordinate": [
                node.location.lon,
                node.location.lat,
            ],

            "tags": tags,
        })


def main():
    parser = argparse.ArgumentParser()

    parser.add_argument("pbf")
    parser.add_argument("config")
    parser.add_argument("output")

    args = parser.parse_args()

    config = json.loads(
        Path(args.config).read_text(
            encoding="utf-8"
        )
    )

    relation_ids = {
        line["relationId"]
        for line in config["lines"]
    }

    print("Collecting relations...")

    relation_extractor = RelationExtractor(
        relation_ids
    )

    relation_extractor.apply_file(
        args.pbf
    )

    way_ids = {
        way_id

        for relation in relation_extractor.relations

        for way_id in relation["wayIds"]
    }

    for line in config["lines"]:
        way_ids.update(
            line.get("includeWayIds", [])
        )

    print("Collecting ways and stations...")

    data_extractor = DataExtractor(
        way_ids
    )

    data_extractor.apply_file(
        args.pbf,
        locations=True,
    )

    found_relation_ids = {
        relation["id"]
        for relation in relation_extractor.relations
    }

    found_way_ids = {
        way["id"]
        for way in data_extractor.ways
    }

    result = {
        "relations": sorted(
            relation_extractor.relations,
            key=lambda item: item["id"],
        ),

        "ways": sorted(
            data_extractor.ways,
            key=lambda item: item["id"],
        ),

        "stations": sorted(
            data_extractor.stations,
            key=lambda item: item["id"],
        ),

        "missingRelationIds": sorted(
            relation_ids - found_relation_ids
        ),

        "missingWayIds": sorted(
            way_ids - found_way_ids
        ),

        "invalidWayIds": sorted(
            set(data_extractor.invalid_ways)
        ),
    }

    output = Path(args.output)

    output.parent.mkdir(
        parents=True,
        exist_ok=True,
    )

    output.write_text(
        json.dumps(
            result,
            ensure_ascii=False,
            indent=2,
        ),

        encoding="utf-8",
    )

    print(f"Relations: {len(result['relations'])}")
    print(f"Ways:      {len(result['ways'])}")
    print(f"Stations:  {len(result['stations'])}")

    print(
        f"Missing relations: "
        f"{result['missingRelationIds']}"
    )

    print(
        f"Missing ways: "
        f"{result['missingWayIds']}"
    )

    print(f"Output: {output}")


if __name__ == "__main__":
    main()