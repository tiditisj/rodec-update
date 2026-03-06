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
        
        if (verLeft[0] > verRight[0]) return true;
        if (verLeft[0] < verRight[0]) return false;
        if (verLeft[1] > verRight[1]) return true;
        if (verLeft[1] < verRight[1]) return false;
        if (verLeft[2] > verRight[2]) return true;
        if (verLeft[2] < verRight[2]) return false;
        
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
    
    update_version_info.add_version(RODEC_MX, "1.0.2", "rodec-mx-1.0.2.img");
    update_version_info.add_version(RODEC_MX, "1.0.3", "rodec-mx-1.0.3.img");
    update_version_info.add_version(RODEC_MX, "1.0.4", "rodec-mx-1.0.4.img");
    update_version_info.add_version(RODEC_MX, "1.0.5", "rodec-mx-1.0.5.img");
    update_version_info.add_version(RODEC_MX, "1.0.6", "rodec-mx-1.0.6.img");

    update_version_info.add_version(RODEC_ONE, "0.1.1", "rodec-one-0.1.1.img");
    update_version_info.add_version(RODEC_ONE, "0.1.2", "rodec-one-0.1.2.img");
    update_version_info.add_version(RODEC_ONE, "0.1.3", "rodec-one-0.1.3.img");
    update_version_info.add_version(RODEC_ONE, "0.1.4", "rodec-one-0.1.4.img");
    update_version_info.add_version(RODEC_ONE, "0.1.5", "rodec-one-0.1.5.img");
    update_version_info.add_version(RODEC_ONE, "1.0.6", "rodec-one-1.0.6.img");
})();
