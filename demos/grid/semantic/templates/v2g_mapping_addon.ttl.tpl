
# ---------------------------------------------------------------------------
# 11. DER V2G Charging Hubs ({version_id} Online Evolution Mapping)
# Discovered via information_schema from `{table_schema}.{table_name}`
# ---------------------------------------------------------------------------
map:V2GChargingHubMap a rr:TriplesMap ;
    rr:logicalTable [ rr:tableName "{table_schema}.{table_name}" ] ;
    rr:subjectMap [
        rr:template "http://vkg.demo/grid/v2g/{{{col_pk}}}" ;
        rr:class cim:V2GChargingHub
    ] ;
    rr:predicateObjectMap [
        rr:predicate cim:IdentifiedObject.mRID ;
        rr:objectMap [ rr:column "{col_pk}" ; rr:datatype xsd:string ]
    ] ;
    rr:predicateObjectMap [
        rr:predicate cim:IdentifiedObject.name ;
        rr:objectMap [ rr:column "{col_name}" ; rr:datatype xsd:string ]
    ] ;
    rr:predicateObjectMap [
        rr:predicate grid:connectedBus ;
        rr:objectMap [ rr:template "http://vkg.demo/grid/bus/{{{col_bus}}}" ]
    ] ;
    rr:predicateObjectMap [
        rr:predicate grid:ratedCapacityMwh ;
        rr:objectMap [ rr:column "{col_capacity}" ; rr:datatype xsd:double ]
    ] ;
    rr:predicateObjectMap [
        rr:predicate grid:maxDischargeMw ;
        rr:objectMap [ rr:column "{col_max_discharge}" ; rr:datatype xsd:double ]
    ] ;
    rr:predicateObjectMap [
        rr:predicate grid:currentDischargeMw ;
        rr:objectMap [ rr:column "{col_cur_discharge}" ; rr:datatype xsd:double ]
    ] ;
    rr:predicateObjectMap [
        rr:predicate grid:socPercent ;
        rr:objectMap [ rr:column "{col_soc}" ; rr:datatype xsd:double ]
    ] ;
    rr:predicateObjectMap [
        rr:predicate grid:chargerCount ;
        rr:objectMap [ rr:column "{col_chargers}" ; rr:datatype xsd:integer ]
    ] ;
    rr:predicateObjectMap [
        rr:predicate grid:hubStatus ;
        rr:objectMap [ rr:column "{col_status}" ; rr:datatype xsd:string ]
    ] .
