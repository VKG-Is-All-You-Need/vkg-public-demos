
# =============================================================================
# Online Schema Evolution Extension ({{ version }}):
# Discovered from PostGIS table {{ schema_name }}.{{ table_name }}
# =============================================================================

s4watr:StormwaterDrain a owl:Class ;
    rdfs:subClassOf s4watr:WaterInfrastructure , geo:Feature , ngsi-ld:Entity ;
    rdfs:label "暴雨内涝排水井"@zh , "Stormwater Drain Node"@en ;
    rdfs:comment "Dynamically evolved SAREF4WATR stormwater drainage monitoring entity discovered from {{ schema_name }}.{{ table_name }}."@en .

water:waterLevelCm a owl:DatatypeProperty .
water:floodRiskThresholdCm a owl:DatatypeProperty .
water:drainStatus a owl:DatatypeProperty .
water:rainfallMmHr a owl:DatatypeProperty .
