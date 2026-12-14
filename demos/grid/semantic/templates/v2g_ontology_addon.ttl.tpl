
# ---------------------------------------------------------------------------
# Online Evolution Extension ({version_id}): Distributed Energy Resources (V2G)
# Discovered via information_schema from `{table_schema}.{table_name}`
# ---------------------------------------------------------------------------
cim:V2GChargingHub a owl:Class ;
    rdfs:subClassOf cim:ConductingEquipment ;
    rdfs:label "V2G 光储充双向充电站 ({table_schema}.{table_name})"@zh .

grid:connectedBus a owl:ObjectProperty ;
    rdfs:domain cim:V2GChargingHub ;
    rdfs:range cim:ConnectivityNode .

grid:ratedCapacityMwh a owl:DatatypeProperty .
grid:maxDischargeMw a owl:DatatypeProperty .
grid:currentDischargeMw a owl:DatatypeProperty .
grid:socPercent a owl:DatatypeProperty .
grid:chargerCount a owl:DatatypeProperty ;
    rdfs:range xsd:integer .
grid:hubStatus a owl:DatatypeProperty ;
    rdfs:range xsd:string .
