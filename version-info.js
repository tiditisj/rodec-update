var update_version_info = {};

(function() {
    'use strict';
    
    update_version_info.available = [];
    
    update_version_info.add_version = function (base_pid, version, filename) {
      
        if (!(base_pid in this.available)) {
            this.available[base_pid] = [];
        }

        this.available[base_pid].push([version, filename]);
    }
    
    function version_greater(left, right) {
        if (left == null) return true;
        if (right == null) return true;
        
        let verLeft = left[0].split("-")[0].split(".");
        let verRight = right[0].split("-")[0].split(".");
        
        if (parseInt(verLeft[0]) > parseInt(verRight[0])) return true;
        if (parseInt(verLeft[0]) < parseInt(verRight[0])) return false;
        if (parseInt(verLeft[1]) > parseInt(verRight[1])) return true;
        if (parseInt(verLeft[1]) < parseInt(verRight[1])) return false;
        if (parseInt(verLeft[2]) > parseInt(verRight[2])) return true;
        if (parseInt(verLeft[2]) < parseInt(verRight[2])) return false;
        
        // equal
        return false;
    }
    
    update_version_info.for_pid = function (pid) {
      const masked_pid = pid & 0xFFE0;
      
      var pid_versions = {}
      pid_versions.find_version = function (current_version) {
          var best = null;
          
          if (!(masked_pid in update_version_info.available)) {
              return best;
          }
          
          for (const ver of update_version_info.available[masked_pid]) {
              if (version_greater(ver, [current_version])) {
                  if (version_greater(ver, best)) {
                      best = ver;
                  }
              }
          }
          
          return best;
      }
      
      return pid_versions;
    }

    const RODEC_MX = 0x7f00;
    const RODEC_ONE = 0x7f80;
    

    update_version_info.add_version(RODEC_MX, "1.0.11", "rodec-mx-1.0.11.img");
    update_version_info.add_version(RODEC_ONE, "1.0.11", "rodec-one-1.0.11.img");
})();
