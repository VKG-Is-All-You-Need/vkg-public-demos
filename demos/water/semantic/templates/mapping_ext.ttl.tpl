
# =============================================================================
# Online Schema Evolution R2RML + GeoSPARQL Mapping ({{ version }}):
# Source: {{ schema_name }}.{{ table_name }} (discovered via information_schema)
# Columns: {{ discovered_column_names }}
# =============================================================================

<#StormwaterDrainMap> a rr:TriplesMap ;
    rr:logicalTable [
        rr:sqlQuery """
            SELECT {{ id_col }}, {{ name_col }}, {{ zone_col }},
                   {{ level_col }}, {{ threshold_col }}, {{ status_col }}, {{ rain_col }}
            FROM {{ schema_name }}.{{ table_name }}
        """
    ] ;
    rr:subjectMap [
        rr:template "https://vkg.city/water/drain/{{ '{' }}{{ id_col }}{{ '}' }}" ;
        rr:class s4watr:StormwaterDrain , s4watr:WaterInfrastructure , geo:Feature
    ] ;
    rr:predicateObjectMap [
        rr:predicate water:entityId ;
        rr:objectMap [ rr:column "{{ id_col }}" ; rr:datatype xsd:string ]
    ] ;
    rr:predicateObjectMap [
        rr:predicate water:name ;
        rr:objectMap [ rr:column "{{ name_col }}" ; rr:datatype xsd:string ]
    ] ;
    rr:predicateObjectMap [
        rr:predicate water:inServiceZone ;
        rr:objectMap [ rr:template "https://vkg.city/water/zone/{{ '{' }}{{ zone_col }}{{ '}' }}" ; rr:termType rr:IRI ]
    ] ;
    rr:predicateObjectMap [
        rr:predicate water:waterLevelCm ;
        rr:objectMap [ rr:column "{{ level_col }}" ; rr:datatype xsd:double ]
    ] ;
    rr:predicateObjectMap [
        rr:predicate water:floodRiskThresholdCm ;
        rr:objectMap [ rr:column "{{ threshold_col }}" ; rr:datatype xsd:double ]
    ] ;
    rr:predicateObjectMap [
        rr:predicate water:drainStatus ;
        rr:objectMap [ rr:column "{{ status_col }}" ; rr:datatype xsd:string ]
    ] ;
    rr:predicateObjectMap [
        rr:predicate water:rainfallMmHr ;
        rr:objectMap [ rr:column "{{ rain_col }}" ; rr:datatype xsd:double ]
    ] ;
    rr:predicateObjectMap [
        rr:predicate geo:hasGeometry ;
        rr:objectMap [ rr:template "https://vkg.city/water/drain/{{ '{' }}{{ id_col }}{{ '}' }}/geom" ; rr:termType rr:IRI ]
    ] .

<#StormwaterDrainGeomMap> a rr:TriplesMap ;
    rr:logicalTable [
        rr:sqlQuery "SELECT {{ id_col }}, ST_AsText({{ geom_col }}) AS geom_wkt FROM {{ schema_name }}.{{ table_name }}"
    ] ;
    rr:subjectMap [
        rr:template "https://vkg.city/water/drain/{{ '{' }}{{ id_col }}{{ '}' }}/geom" ;
        rr:class geo:Geometry
    ] ;
    rr:predicateObjectMap [
        rr:predicate geo:asWKT ;
        rr:objectMap [ rr:column "geom_wkt" ; rr:datatype geo:wktLiteral ]
    ] .
